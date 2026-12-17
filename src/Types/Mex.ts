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
