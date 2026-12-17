import {
	CONTACT_MEX_FALLBACK_QUERY_ID,
	getContactMexQueryId,
	isMexUserReachable,
	isValidMexQueryId,
	mexUserVerdict,
	QueryIds,
	setContactMexQueryId
} from '../../Types/Mex'

describe('mexUserVerdict', () => {
	const jid = '1@s.whatsapp.net'

	it('accepts an explicit reachable answer', () => {
		expect(mexUserVerdict({ jid, reachability_info: { is_reachable: true } })).toBe('exists')
		expect(isMexUserReachable({ jid, reachability_info: { is_reachable: true } })).toBe(true)
	})

	it('treats a missing or null row as absent', () => {
		expect(mexUserVerdict(null)).toBe('absent')
		expect(mexUserVerdict(undefined)).toBe('absent')
	})

	it('reads NOT_ALLOWED reachability with no corroboration as absent', () => {
		expect(
			mexUserVerdict({ jid, reachability_info: { status: 'NOT_ALLOWED' }, username_info: { status: 'NOT_ALLOWED' } })
		).toBe('absent')
	})

	it('reads an explicit is_reachable=false as absent', () => {
		expect(mexUserVerdict({ jid, reachability_info: { is_reachable: false } })).toBe('absent')
	})

	it('reads a row without a reachability block or corroboration as absent', () => {
		expect(mexUserVerdict({ jid, reachability_info: null, country_code: null })).toBe('absent')
	})

	it('never turns a corroboration alone into a positive', () => {
		// Old parser answered `true` here; a country_code is not a reachability answer.
		expect(mexUserVerdict({ jid, country_code: 'UY' })).toBe('unknown')
		expect(mexUserVerdict({ jid, username_info: { status: 'NO_CHANGE' } })).toBe('unknown')
		expect(isMexUserReachable({ jid, country_code: 'UY' })).toBe(false)
	})

	it('flags a negative reachability contradicted by a country code as unknown', () => {
		expect(mexUserVerdict({ jid, reachability_info: { is_reachable: false }, country_code: 'BR' })).toBe('unknown')
		expect(mexUserVerdict({ jid, reachability_info: { status: 'NOT_ALLOWED' }, country_code: 'BR' })).toBe('unknown')
	})

	it('does not guess on a reachability status it does not know', () => {
		expect(mexUserVerdict({ jid, reachability_info: { status: 'RATE_LIMITED' } })).toBe('unknown')
		expect(mexUserVerdict({ jid, reachability_info: {} })).toBe('unknown')
	})
})

describe('contact mex doc id', () => {
	afterEach(() => setContactMexQueryId(QueryIds.CONTACT_MEX))

	it('defaults to the Android UsyncQuery id', () => {
		expect(getContactMexQueryId()).toBe(QueryIds.CONTACT_MEX)
	})

	it('keeps the previous generation id distinct from the default', () => {
		expect(CONTACT_MEX_FALLBACK_QUERY_ID).not.toBe(QueryIds.CONTACT_MEX)
		expect(isValidMexQueryId(CONTACT_MEX_FALLBACK_QUERY_ID)).toBe(true)
	})

	it('swaps the id and returns the previous one', () => {
		const previous = setContactMexQueryId('12345678901234567')
		expect(previous).toBe(QueryIds.CONTACT_MEX)
		expect(getContactMexQueryId()).toBe('12345678901234567')
	})

	it('refuses an invalid id and keeps the current one', () => {
		expect(() => setContactMexQueryId('abc')).toThrow(TypeError)
		expect(getContactMexQueryId()).toBe(QueryIds.CONTACT_MEX)
	})
})
