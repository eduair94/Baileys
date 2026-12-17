export enum XWAPaths {
	xwa2_newsletter_create = 'xwa2_newsletter_create',
	xwa2_newsletter_subscribers = 'xwa2_newsletter_subscribers',
	xwa2_newsletter_view = 'xwa2_newsletter_view',
	xwa2_newsletter_metadata = 'xwa2_newsletter',
	xwa2_newsletter_admin_count = 'xwa2_newsletter_admin',
	xwa2_newsletter_mute_v2 = 'xwa2_newsletter_mute_v2',
	xwa2_newsletter_unmute_v2 = 'xwa2_newsletter_unmute_v2',
	xwa2_newsletter_follow = 'xwa2_newsletter_follow',
	xwa2_newsletter_unfollow = 'xwa2_newsletter_unfollow',
	xwa2_newsletter_join_v2 = 'xwa2_newsletter_join_v2',
	xwa2_newsletter_leave_v2 = 'xwa2_newsletter_leave_v2',
	xwa2_newsletter_change_owner = 'xwa2_newsletter_change_owner',
	xwa2_newsletter_demote = 'xwa2_newsletter_demote',
	xwa2_newsletter_delete_v2 = 'xwa2_newsletter_delete_v2',
	xwa2_fetch_account_reachout_timelock = 'xwa2_fetch_account_reachout_timelock',
	xwa2_message_capping_info = 'xwa2_message_capping_info',
	xwa2_fetch_wa_users = 'xwa2_fetch_wa_users'
}

export enum QueryIds {
	CREATE = '8823471724422422',
	UPDATE_METADATA = '24250201037901610',
	METADATA = '6563316087068696',
	SUBSCRIBERS = '9783111038412085',
	FOLLOW = '24404358912487870',
	UNFOLLOW = '9767147403369991',
	MUTE = '29766401636284406',
	UNMUTE = '9864994326891137',
	ADMIN_COUNT = '7130823597031706',
	CHANGE_OWNER = '7341777602580933',
	DEMOTE = '6551828931592903',
	DELETE = '30062808666639665',
	REACHOUT_TIMELOCK = '23983697327930364',
	MESSAGE_CAPPING_INFO = '24503548349331633',
	// Android `UsyncQuery` with the MEX-only `reachability` protocol — the
	// official client's own way of asking whether a number is registered,
	// served by the MEX backend like FetchUserPictureInfo.
	CONTACT_MEX = '29124469490552615',
	// Android `FetchUserPictureInfo`; rotates with app versions, see WA_GRAPHQL_MEX_IDS.
	// The id actually sent is getUserPictureInfoQueryId(): this value is only its default.
	USER_PICTURE_INFO = '25816959087973107'
}

// A persisted-query doc_id is a plain decimal number. Anything else (spaces,
// newlines, Unicode digits) would end up verbatim in the `query_id` attribute.
const MEX_QUERY_ID_PATTERN = /^\d{5,20}$/

export const isValidMexQueryId = (id: unknown): id is string => typeof id === 'string' && MEX_QUERY_ID_PATTERN.test(id)

// The picture query's doc_id rotates with app versions while the rest of the
// protocol stays put, so a consumer that learns the current id (and has
// probed it) can swap it in without rebuilding the library. Process-wide on
// purpose: every socket of the process talks to the same server.
let userPictureInfoQueryId: string = QueryIds.USER_PICTURE_INFO

/** The `FetchUserPictureInfo` doc_id sent by `profilePictureInfo`. */
export const getUserPictureInfoQueryId = (): string => userPictureInfoQueryId

/**
 * Replace the `FetchUserPictureInfo` doc_id for every socket of this process.
 * Returns the previous id, so a rollback is a second call with it. Throws a
 * TypeError (and keeps the current id) unless `id` is 5-20 ASCII digits.
 */
export const setUserPictureInfoQueryId = (id: string): string => {
	if (!isValidMexQueryId(id)) {
		throw new TypeError('FetchUserPictureInfo doc_id must be 5-20 digits')
	}

	const previous = userPictureInfoQueryId
	userPictureInfoQueryId = id
	return previous
}

// `UsyncQuery` doc_id: same rotation story as the picture id, but it also has
// a second persisted id from the previous app generation that the server kept
// answering (used once when the primary answers 400).
export const CONTACT_MEX_FALLBACK_QUERY_ID = '38635300486116501'
let contactMexQueryId: string = QueryIds.CONTACT_MEX

/** The `UsyncQuery` doc_id sent by `onWhatsAppMex`. */
export const getContactMexQueryId = (): string => contactMexQueryId

/** Replace the `UsyncQuery` doc_id process-wide; returns the previous id. */
export const setContactMexQueryId = (id: string): string => {
	if (!isValidMexQueryId(id)) {
		throw new TypeError('UsyncQuery doc_id must be 5-20 digits')
	}

	const previous = contactMexQueryId
	contactMexQueryId = id
	return previous
}

/** One row of the MEX `UsyncQuery` answer, only the parts existence needs. */
export type WAContactMexUser = {
	jid?: string | null
	country_code?: string | null
	reachability_info?: { is_reachable?: boolean | null; status?: string | null } | null
	username_info?: { status?: string | null } | null
}

/**
 * What one `xwa2_fetch_wa_users` row says about a number:
 * - `exists`: `reachability_info.is_reachable === true`, the explicit answer.
 * - `absent`: no row, or a negative reachability answer (`is_reachable === false`,
 *   `NOT_ALLOWED`, or no reachability block) with nothing contradicting it.
 * - `unknown`: the row contradicts itself (negative reachability but a
 *   `country_code` or a `NO_CHANGE` username, which only registered users
 *   carry) or carries a reachability status this parser does not know. The
 *   caller must ask another source; the parser never turns doubt into an answer.
 *
 * `about_status_info` is not read: it is NOT_ALLOWED for ordinary existing users.
 */
export type ContactMexVerdict = 'exists' | 'absent' | 'unknown'

/** Reachability statuses that mean "no account" (verified on live sessions). */
const ABSENT_REACHABILITY_STATUSES = new Set(['NOT_ALLOWED'])

export const mexUserVerdict = (user: WAContactMexUser | null | undefined): ContactMexVerdict => {
	if (!user || typeof user !== 'object') return 'absent'

	const reachability = user.reachability_info
	if (reachability?.is_reachable === true) return 'exists'

	const corroborated = !!user.country_code || user.username_info?.status === 'NO_CHANGE'
	const status = reachability?.status
	const knownNegative =
		reachability?.is_reachable === false ||
		!reachability ||
		(typeof status === 'string' && ABSENT_REACHABILITY_STATUSES.has(status))
	if (!knownNegative) return 'unknown'
	return corroborated ? 'unknown' : 'absent'
}

/** True only for an explicit `is_reachable === true` row. */
export const isMexUserReachable = (user: WAContactMexUser | null | undefined): boolean =>
	mexUserVerdict(user) === 'exists'

/** Picture state of one user from the MEX `FetchUserPictureInfo` query. */
export type WAUserPictureInfo =
	| { status: 'found'; url: string; directPath?: string; id?: string; type?: string }
	| { status: 'no_picture' }
	| { status: 'not_authorized' }
	| { status: 'unknown' }
export type NewsletterUpdate = {
	name?: string
	description?: string
	picture?: string
}
export interface NewsletterCreateResponse {
	id: string
	state: { type: string }
	thread_metadata: {
		creation_time: string
		description: { id: string; text: string; update_time: string }
		handle: string | null
		invite: string
		name: { id: string; text: string; update_time: string }
		picture: { direct_path: string; id: string; type: string }
		preview: { direct_path: string; id: string; type: string }
		subscribers_count: string
		verification: 'VERIFIED' | 'UNVERIFIED'
	}
	viewer_metadata: {
		mute: 'ON' | 'OFF'
		role: NewsletterViewRole
	}
}
export interface NewsletterCreateResponse {
	id: string
	state: { type: string }
	thread_metadata: {
		creation_time: string
		description: { id: string; text: string; update_time: string }
		handle: string | null
		invite: string
		name: { id: string; text: string; update_time: string }
		picture: { direct_path: string; id: string; type: string }
		preview: { direct_path: string; id: string; type: string }
		subscribers_count: string
		verification: 'VERIFIED' | 'UNVERIFIED'
	}
	viewer_metadata: {
		mute: 'ON' | 'OFF'
		role: NewsletterViewRole
	}
}
export type NewsletterViewRole = 'ADMIN' | 'GUEST' | 'OWNER' | 'SUBSCRIBER'
export interface NewsletterMetadata {
	id: string
	owner?: string
	name: string
	description?: string
	invite?: string
	creation_time?: number
	subscribers?: number
	picture?: {
		url?: string
		directPath?: string
		mediaKey?: string
		id?: string
	}
	verification?: 'VERIFIED' | 'UNVERIFIED'
	reaction_codes?: {
		code: string
		count: number
	}[]
	mute_state?: 'ON' | 'OFF'
	thread_metadata?: {
		creation_time?: number
		name?: string
		description?: string
	}
}
