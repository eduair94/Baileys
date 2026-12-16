import { buildProfilePictureQueryContent, parseUserPictureInfo } from '../../Socket/chats'
import type { BinaryNode } from '../../WABinary'

describe('buildProfilePictureQueryContent', () => {
	it('builds a profile picture query without tctoken content', () => {
		expect(buildProfilePictureQueryContent('preview')).toEqual([
			{
				tag: 'picture',
				attrs: { type: 'preview', query: 'url' }
			}
		])
	})

	it('nests tctoken under the picture node', () => {
		const tcToken: BinaryNode = {
			tag: 'tctoken',
			attrs: { t: '1770000000' },
			content: Buffer.from([4, 1, 33])
		}

		expect(buildProfilePictureQueryContent('image', [tcToken])).toEqual([
			{
				tag: 'picture',
				attrs: { type: 'image', query: 'url' },
				content: [tcToken]
			}
		])
	})
})

describe('parseUserPictureInfo', () => {
	it('reads the picture URL of a redirect answer', () => {
		expect(
			parseUserPictureInfo({
				__typename: 'XWA2PictureURL',
				data: 'https://pps.whatsapp.net/v/t61.24694-24/1_n.jpg',
				direct_path: '/v/t61.24694-24/1_n.jpg',
				id: '1929403068',
				type: 'IMAGE'
			})
		).toEqual({
			status: 'found',
			url: 'https://pps.whatsapp.net/v/t61.24694-24/1_n.jpg',
			directPath: '/v/t61.24694-24/1_n.jpg',
			id: '1929403068',
			type: 'IMAGE'
		})
	})

	it('maps an EMPTY status to no picture', () => {
		expect(parseUserPictureInfo({ __typename: 'XWA2ResponseStatus', status: 'EMPTY' })).toEqual({
			status: 'no_picture'
		})
	})

	it('maps NOT_ALLOWED to not authorized', () => {
		expect(parseUserPictureInfo({ __typename: 'XWA2ResponseStatus', status: 'NOT_ALLOWED' })).toEqual({
			status: 'not_authorized'
		})
	})

	it('answers unknown for a missing or unrecognised payload', () => {
		expect(parseUserPictureInfo(undefined)).toEqual({ status: 'unknown' })
		expect(parseUserPictureInfo({ status: 'SOMETHING_ELSE' })).toEqual({ status: 'unknown' })
	})
})
