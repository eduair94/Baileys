import { Boom } from '@hapi/boom'
import {
	CONTACT_MEX_FALLBACK_QUERY_ID,
	type ContactMexVerdict,
	getContactMexQueryId,
	mexUserVerdict,
	type WAContactMexUser,
	XWAPaths
} from '../Types'
import type { ILogger } from '../Utils/logger'
import type { BinaryNode } from '../WABinary'
import { executeWMexQuery } from './mex'

/**
 * Most JIDs one `UsyncQuery` carries. Live sessions answered 50/100/150/200
 * in ~300 ms with every row; bigger lists are split into sequential queries.
 */
export const CONTACT_MEX_MAX_BATCH = 200

// E.164: at most 15 digits. Shorter than 6 is not a subscriber number anywhere.
const PN_DIGITS = /^\d{6,15}$/
// What a human-typed number may carry besides digits: `+1 (555) 123-4567`.
const PN_SEPARATORS = /[\s\-().]/g

export type ContactMexInput =
	/** A phone number, normalized to `digits@s.whatsapp.net`. */
	| { kind: 'pn'; jid: string }
	/** Not a phone number MEX can answer for (LID, hosted, other server): ask the classic query. */
	| { kind: 'other'; input: string }
	/** Not a phone spelling MEX can be asked about (the classic query gets it). */
	| { kind: 'invalid' }

/**
 * Read one caller input. Accepts `+NNN`, `NNN`, `NNN@s.whatsapp.net`,
 * `NNN@c.us` and `NNN:device@s.whatsapp.net`. LIDs are NOT translated to a
 * phone JID (a LID's user part is not a phone number): they go back to the
 * caller as `other`.
 */
export const readContactMexInput = (input: unknown): ContactMexInput => {
	if (typeof input !== 'string') return { kind: 'invalid' }
	const trimmed = input.trim()
	const at = trimmed.indexOf('@')
	const user = (at === -1 ? trimmed : trimmed.slice(0, at)).split(':')[0] ?? ''
	const server = at === -1 ? 's.whatsapp.net' : trimmed.slice(at + 1).toLowerCase()

	if (server !== 's.whatsapp.net' && server !== 'c.us') {
		return user ? { kind: 'other', input: trimmed } : { kind: 'invalid' }
	}

	const digits = user.replace(/^\+/, '').replace(PN_SEPARATORS, '')
	return PN_DIGITS.test(digits) ? { kind: 'pn', jid: `${digits}@s.whatsapp.net` } : { kind: 'invalid' }
}

/**
 * The exact variables the Android client sends. Every `include_*` flag is a
 * required Boolean server-side, and `context` must be the uppercase enum:
 * leaving either out makes the server answer 400. `include_reachability` is
 * the one that carries the verdict; country code and username corroborate it.
 */
export const buildContactMexVariables = (jids: string[]) => ({
	include_about_status: false,
	include_country_code: true,
	include_username: true,
	include_orgs: false,
	include_reachability: true,
	input: {
		query_input: jids.map(jid => ({ jid })),
		telemetry: { context: 'INTERACTIVE' }
	}
})

export type ContactMexResolution = {
	/** Registered JIDs, as the server spelled them (same contract as `onWhatsApp`). */
	rows: { jid: string; exists: true }[]
	/** Queried JIDs this answer cannot decide; ask the classic query for them. */
	unresolved: string[]
}

/**
 * Map one `xwa2_fetch_wa_users` answer back onto the JIDs that were asked.
 *
 * Rows are matched by `jid`, never by position: the server de-duplicates and
 * may answer `null` for numbers without an account. A queried JID with no row
 * is absent, unless the answer also carries a row for a JID nobody asked for
 * (a canonicalized form, e.g. a Brazilian 9-digit variant): then the missing
 * ones are `unresolved` rather than guessed absent.
 *
 * Throws on anything that is not a list, or a list longer than the query: a
 * reshaped answer must reach the caller as an error, never as "nobody exists".
 */
export const resolveContactMexRows = (queried: string[], users: unknown): ContactMexResolution => {
	if (!Array.isArray(users)) {
		throw new Boom('UsyncQuery answered without a user list', { statusCode: 500, data: { type: typeof users } })
	}

	if (users.length > queried.length) {
		throw new Boom(`UsyncQuery answered ${users.length} rows for ${queried.length} JIDs`, { statusCode: 500 })
	}

	const asked = new Set(queried)
	const verdicts = new Map<string, ContactMexVerdict>()
	const rows: { jid: string; exists: true }[] = []
	let unattributed = false

	for (const user of users as (WAContactMexUser | null)[]) {
		if (!user || typeof user !== 'object') continue
		const verdict = mexUserVerdict(user)
		const read = typeof user.jid === 'string' ? readContactMexInput(user.jid) : { kind: 'invalid' as const }
		if (read.kind !== 'pn') {
			if (verdict !== 'absent') unattributed = true
			continue
		}

		if (!asked.has(read.jid)) {
			if (verdict !== 'absent') unattributed = true
			if (verdict === 'exists') rows.push({ jid: read.jid, exists: true })
			continue
		}

		const previous = verdicts.get(read.jid)
		verdicts.set(read.jid, previous && previous !== verdict ? 'unknown' : verdict)
	}

	const unresolved: string[] = []
	for (const jid of queried) {
		const verdict = verdicts.get(jid) ?? (unattributed ? 'unknown' : 'absent')
		if (verdict === 'exists') rows.push({ jid, exists: true })
		else if (verdict === 'unknown') unresolved.push(jid)
	}

	return { rows, unresolved }
}

export type ContactMexLookup = ContactMexResolution & {
	/** The doc_id that answered the last query. */
	queryId: string
	/** True when the primary doc_id answered 400 and the previous generation's id answered instead. */
	usedFallback: boolean
}

export type ContactMexDeps = {
	query: (node: BinaryNode, timeoutMs?: number) => Promise<BinaryNode>
	generateMessageTag: () => string
	logger?: Pick<ILogger, 'debug'>
}

const statusCodeOf = (error: unknown) => (error as { output?: { statusCode?: number } })?.output?.statusCode

/**
 * Existence check over the MEX `UsyncQuery` (reachability protocol): the
 * official client's own path, served by the MEX backend instead of the usync
 * IQ's `contact` protocol, which shares the backend WhatsApp shadow-throttles.
 *
 * The doc_id rotates with app versions. A 400 on the primary id is retried
 * exactly once with the previous generation's id; any other error, or a
 * fallback that fails too, surfaces the primary's error unchanged.
 */
export const lookupContactsMex = async (
	deps: ContactMexDeps,
	inputs: string[],
	options: { timeoutMs?: number } = {}
): Promise<ContactMexLookup> => {
	const pn = new Set<string>()
	const unresolved: string[] = []
	for (const input of inputs) {
		const read = readContactMexInput(input)
		if (read.kind === 'pn') {
			pn.add(read.jid)
			continue
		}

		// LIDs and spellings MEX cannot take go back to the caller's classic
		// query, which sees exactly what it saw before the bypass.
		const back = read.kind === 'other' ? read.input : typeof input === 'string' ? input.trim() : ''
		if (back && !unresolved.includes(back)) unresolved.push(back)
	}

	const result: ContactMexLookup = { rows: [], unresolved, queryId: getContactMexQueryId(), usedFallback: false }
	const jids = [...pn]
	const query = (node: BinaryNode) => deps.query(node, options.timeoutMs)

	for (let start = 0; start < jids.length; start += CONTACT_MEX_MAX_BATCH) {
		const chunk = jids.slice(start, start + CONTACT_MEX_MAX_BATCH)
		const variables = buildContactMexVariables(chunk)
		const run = (queryId: string) =>
			executeWMexQuery<unknown>(variables, queryId, XWAPaths.xwa2_fetch_wa_users, query, deps.generateMessageTag)

		const primary = getContactMexQueryId()
		let users: unknown
		let queryId = primary
		try {
			users = await run(primary)
		} catch (error) {
			if (statusCodeOf(error) !== 400 || primary === CONTACT_MEX_FALLBACK_QUERY_ID) {
				throw error
			}

			deps.logger?.debug({ queryId: primary }, 'UsyncQuery doc_id answered 400, retrying the previous generation id')
			try {
				users = await run(CONTACT_MEX_FALLBACK_QUERY_ID)
			} catch (fallbackError) {
				deps.logger?.debug({ err: fallbackError }, 'UsyncQuery fallback doc_id failed too')
				throw error
			}

			queryId = CONTACT_MEX_FALLBACK_QUERY_ID
			result.usedFallback = true
		}

		const resolved = resolveContactMexRows(chunk, users)
		result.rows.push(...resolved.rows)
		result.unresolved.push(...resolved.unresolved)
		result.queryId = queryId
	}

	const seen = new Set<string>()
	result.rows = result.rows.filter(row => !seen.has(row.jid) && !!seen.add(row.jid))
	return result
}
