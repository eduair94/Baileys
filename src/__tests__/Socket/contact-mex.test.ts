import { jest } from '@jest/globals'
import {
	buildContactMexVariables,
	CONTACT_MEX_MAX_BATCH,
	lookupContactsMex,
	readContactMexInput,
	resolveContactMexRows
} from '../../Socket/contact-mex'
import { CONTACT_MEX_FALLBACK_QUERY_ID, QueryIds, setContactMexQueryId } from '../../Types/Mex'
import type { BinaryNode } from '../../WABinary'

const reachable = (jid: string) => ({ jid, country_code: 'US', reachability_info: { is_reachable: true } })
const notAllowed = (jid: string) => ({ jid, reachability_info: { status: 'NOT_ALLOWED' } })

/** An `iq` answer as the server sends it: a `result` child holding the GraphQL JSON. */
const answer = (body: unknown): BinaryNode => ({
	tag: 'iq',
	attrs: { type: 'result' },
	content: [{ tag: 'result', attrs: {}, content: Buffer.from(JSON.stringify(body)) }]
})
const rowsAnswer = (rows: unknown) => answer({ data: { xwa2_fetch_wa_users: rows } })
const graphqlError = (code: number) =>
	answer({ errors: [{ message: `code ${code}`, extensions: { error_code: code } }] })

type Sent = { node: BinaryNode; timeoutMs?: number; queryId: string; variables: any }

/** A fake `query` that records each stanza and answers from a script. */
function fakeQuery(reply: (sent: Sent, index: number) => BinaryNode | Promise<BinaryNode>) {
	const sent: Sent[] = []
	const query = jest.fn(async (node: BinaryNode, timeoutMs?: number) => {
		const child = (node.content as BinaryNode[])[0]!
		const record: Sent = {
			node,
			timeoutMs,
			queryId: child.attrs.query_id!,
			variables: JSON.parse((child.content as Buffer).toString()).variables
		}
		sent.push(record)
		return reply(record, sent.length - 1)
	})
	let tag = 0
	return { query, sent, deps: { query, generateMessageTag: () => `tag-${++tag}` } }
}

afterEach(() => setContactMexQueryId(QueryIds.CONTACT_MEX))

describe('readContactMexInput', () => {
	it('normalizes every phone spelling to one JID', () => {
		for (const input of [
			'+15551234567',
			'15551234567',
			'15551234567@s.whatsapp.net',
			'15551234567@c.us',
			'15551234567:12@s.whatsapp.net',
			' +1 (555) 123-4567 '
		]) {
			expect(readContactMexInput(input)).toEqual({ kind: 'pn', jid: '15551234567@s.whatsapp.net' })
		}
	})

	it('never turns a LID or another server into a phone JID', () => {
		expect(readContactMexInput('123456789012345@lid')).toEqual({ kind: 'other', input: '123456789012345@lid' })
		expect(readContactMexInput('15551234567@hosted')).toEqual({ kind: 'other', input: '15551234567@hosted' })
	})

	it('drops junk instead of extracting digits from it', () => {
		for (const input of ['x15551234567x', 'abc', '', '+', '123', '1234567890123456', '@s.whatsapp.net']) {
			expect(readContactMexInput(input)).toEqual({ kind: 'invalid' })
		}
		expect(readContactMexInput(42 as unknown as string)).toEqual({ kind: 'invalid' })
	})
})

describe('resolveContactMexRows', () => {
	const a = '15550000001@s.whatsapp.net'
	const b = '15550000002@s.whatsapp.net'

	it('maps by jid, not by position, and skips null rows', () => {
		expect(resolveContactMexRows([a, b], [null, reachable(b)])).toEqual({
			rows: [{ jid: b, exists: true }],
			unresolved: []
		})
	})

	it('reads a missing row as absent', () => {
		expect(resolveContactMexRows([a, b], [reachable(a)])).toEqual({ rows: [{ jid: a, exists: true }], unresolved: [] })
	})

	it('marks contradictory duplicate rows unresolved', () => {
		expect(resolveContactMexRows([a, b], [reachable(a), notAllowed(a)])).toEqual({ rows: [], unresolved: [a] })
	})

	it('keeps an unasked registered jid and stops guessing on the missing ones', () => {
		const canonical = '5511987654321@s.whatsapp.net'
		expect(resolveContactMexRows(['551187654321@s.whatsapp.net'], [reachable(canonical)])).toEqual({
			rows: [{ jid: canonical, exists: true }],
			unresolved: ['551187654321@s.whatsapp.net']
		})
	})

	it('throws on an answer that is not a list (never "nobody exists")', () => {
		expect(() => resolveContactMexRows([a], null)).toThrow(/without a user list/)
		expect(() => resolveContactMexRows([a], { jid: a })).toThrow(/without a user list/)
	})

	it('throws when the answer has more rows than JIDs asked', () => {
		expect(() => resolveContactMexRows([a], [reachable(a), reachable(b)])).toThrow(/2 rows for 1 JIDs/)
	})
})

describe('lookupContactsMex', () => {
	const a = '15550000001@s.whatsapp.net'
	const b = '15550000002@s.whatsapp.net'

	it('sends the exact w:mex envelope', async () => {
		const { deps, sent } = fakeQuery(() => rowsAnswer([reachable(a)]))
		await lookupContactsMex(deps, ['+15550000001'], { timeoutMs: 4321 })

		expect(sent).toHaveLength(1)
		const { node, timeoutMs, queryId, variables } = sent[0]!
		expect(node.tag).toBe('iq')
		expect(node.attrs).toEqual({ id: 'tag-1', type: 'get', to: '@s.whatsapp.net', xmlns: 'w:mex' })
		expect((node.content as BinaryNode[])[0]!.tag).toBe('query')
		expect(queryId).toBe(QueryIds.CONTACT_MEX)
		expect(timeoutMs).toBe(4321)
		expect(variables).toEqual({
			include_about_status: false,
			include_country_code: true,
			include_username: true,
			include_orgs: false,
			include_reachability: true,
			input: { query_input: [{ jid: a }], telemetry: { context: 'INTERACTIVE' } }
		})
		expect(variables).toEqual(buildContactMexVariables([a]))
	})

	it('returns registered rows, de-duplicates and hands LIDs and unreadable inputs back', async () => {
		const { deps, sent } = fakeQuery(() => rowsAnswer([reachable(a), null]))
		const out = await lookupContactsMex(deps, [
			a,
			'+15550000001',
			'15550000001:3@s.whatsapp.net',
			b,
			'garbage',
			'99@lid'
		])

		expect(sent[0]!.variables.input.query_input).toEqual([{ jid: a }, { jid: b }])
		expect(out).toEqual({
			rows: [{ jid: a, exists: true }],
			unresolved: ['garbage', '99@lid'],
			queryId: QueryIds.CONTACT_MEX,
			usedFallback: false
		})
	})

	it('sends nothing when no input is a phone number', async () => {
		const { deps, query } = fakeQuery(() => rowsAnswer([]))
		expect(await lookupContactsMex(deps, ['junk', ' 1@lid', '', 42 as unknown as string])).toMatchObject({
			rows: [],
			unresolved: ['junk', '1@lid']
		})
		expect(query).not.toHaveBeenCalled()
	})

	it('retries a 400 exactly once on the previous generation id', async () => {
		const { deps, sent } = fakeQuery((_, i) => (i === 0 ? graphqlError(400) : rowsAnswer([reachable(a)])))
		const out = await lookupContactsMex(deps, [a])

		expect(sent.map(s => s.queryId)).toEqual([QueryIds.CONTACT_MEX, CONTACT_MEX_FALLBACK_QUERY_ID])
		expect(out).toMatchObject({
			rows: [{ jid: a, exists: true }],
			usedFallback: true,
			queryId: CONTACT_MEX_FALLBACK_QUERY_ID
		})
	})

	it('surfaces the primary error when the fallback fails too', async () => {
		const { deps, sent } = fakeQuery((_, i) => (i === 0 ? graphqlError(400) : graphqlError(500)))
		await expect(lookupContactsMex(deps, [a])).rejects.toMatchObject({ output: { statusCode: 400 } })
		expect(sent).toHaveLength(2)
	})

	it('does not fall back on a non-400 error', async () => {
		const { deps, sent } = fakeQuery(() => graphqlError(500))
		await expect(lookupContactsMex(deps, [a])).rejects.toMatchObject({ output: { statusCode: 500 } })
		expect(sent).toHaveLength(1)
	})

	it('does not fall back on a transport error (timeout)', async () => {
		const { deps, query } = fakeQuery(() => {
			throw Object.assign(new Error('Timed Out'), { output: { statusCode: 408 } })
		})
		await expect(lookupContactsMex(deps, [a])).rejects.toThrow('Timed Out')
		expect(query).toHaveBeenCalledTimes(1)
	})

	it('does not loop when the primary already is the fallback id', async () => {
		setContactMexQueryId(CONTACT_MEX_FALLBACK_QUERY_ID)
		const { deps, sent } = fakeQuery(() => graphqlError(400))
		await expect(lookupContactsMex(deps, [a])).rejects.toMatchObject({ output: { statusCode: 400 } })
		expect(sent).toHaveLength(1)
	})

	it('sends the adopted doc_id', async () => {
		setContactMexQueryId('12345678901234567')
		const { deps, sent } = fakeQuery(() => rowsAnswer([]))
		await lookupContactsMex(deps, [a])
		expect(sent[0]!.queryId).toBe('12345678901234567')
	})

	it('rejects a reshaped answer instead of reporting everyone absent', async () => {
		const { deps } = fakeQuery(() => answer({ data: { xwa2_fetch_wa_users: null } }))
		await expect(lookupContactsMex(deps, [a])).rejects.toThrow(/without a user list/)
	})

	it(`splits more than ${CONTACT_MEX_MAX_BATCH} JIDs into bounded queries`, async () => {
		const numbers = Array.from({ length: CONTACT_MEX_MAX_BATCH + 5 }, (_, i) => `1555${String(i).padStart(7, '0')}`)
		const { deps, sent } = fakeQuery(s =>
			rowsAnswer(s.variables.input.query_input.map(({ jid }: { jid: string }) => reachable(jid)))
		)
		const out = await lookupContactsMex(deps, numbers)

		expect(sent.map(s => s.variables.input.query_input.length)).toEqual([CONTACT_MEX_MAX_BATCH, 5])
		expect(out.rows).toHaveLength(CONTACT_MEX_MAX_BATCH + 5)
	})
})
