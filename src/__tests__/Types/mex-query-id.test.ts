import { getUserPictureInfoQueryId, isValidMexQueryId, QueryIds, setUserPictureInfoQueryId } from '../../Types/Mex'

describe('USER_PICTURE_INFO query id', () => {
	afterEach(() => {
		setUserPictureInfoQueryId(QueryIds.USER_PICTURE_INFO)
	})

	it('starts at the pinned default', () => {
		expect(getUserPictureInfoQueryId()).toBe(QueryIds.USER_PICTURE_INFO)
	})

	it('adopts a new id and hands back the previous one for rollback', () => {
		const previous = setUserPictureInfoQueryId('12345678901234567')
		expect(previous).toBe(QueryIds.USER_PICTURE_INFO)
		expect(getUserPictureInfoQueryId()).toBe('12345678901234567')

		expect(setUserPictureInfoQueryId(previous)).toBe('12345678901234567')
		expect(getUserPictureInfoQueryId()).toBe(QueryIds.USER_PICTURE_INFO)
	})

	it.each([
		['too short', '1234'],
		['too long', '123456789012345678901'],
		['not digits', '2581695908797310x'],
		['padded', ' 25816959087973107'],
		['trailing newline', '25816959087973107\n'],
		['empty', ''],
		['non-ASCII digits', '٢٥٨١٦٩٥٩٠٨٧٩٧٣١٠٧']
	])('refuses an id that is %s and keeps the current one', (_label, bad) => {
		expect(isValidMexQueryId(bad)).toBe(false)
		expect(() => setUserPictureInfoQueryId(bad)).toThrow(TypeError)
		expect(getUserPictureInfoQueryId()).toBe(QueryIds.USER_PICTURE_INFO)
	})

	it('refuses values that are not strings', () => {
		for (const bad of [undefined, null, 25816959087973107, {}] as unknown[]) {
			expect(isValidMexQueryId(bad)).toBe(false)
			expect(() => setUserPictureInfoQueryId(bad as string)).toThrow(TypeError)
		}

		expect(getUserPictureInfoQueryId()).toBe(QueryIds.USER_PICTURE_INFO)
	})

	it('accepts the 5- and 20-digit bounds', () => {
		expect(isValidMexQueryId('12345')).toBe(true)
		expect(isValidMexQueryId('12345678901234567890')).toBe(true)
	})
})
