import { Boom } from '@hapi/boom'
import { assertUSyncAnswer } from '../../Socket/socket'
import { DisconnectReason } from '../../Types'
import { USyncQuery } from '../../WAUSync'

const reply = (attrs: Record<string, string>, content?: unknown[]) =>
	new USyncQuery()
		.withContactProtocol()
		.parseUSyncQueryResult({ tag: 'iq', attrs, ...(content ? { content } : {}) } as never)

describe('assertUSyncAnswer', () => {
	it.each([
		['the query timed out', undefined],
		['the reply is not a result', reply({ type: 'error' })]
	])('throws a timeout when %s', (_case, result) => {
		let thrown: unknown
		try {
			assertUSyncAnswer(result)
		} catch (error) {
			thrown = error
		}

		expect(thrown).toBeInstanceOf(Boom)
		expect((thrown as Boom).output.statusCode).toBe(DisconnectReason.timedOut)
		expect((thrown as Boom).message).toMatch(/timeout/)
	})

	it('keeps an answer that lists nobody as registered', () => {
		const user = {
			tag: 'user',
			attrs: { jid: '1@s.whatsapp.net' },
			content: [{ tag: 'contact', attrs: { type: 'out' } }]
		}
		const usync = { tag: 'usync', attrs: {}, content: [{ tag: 'list', attrs: {}, content: [user] }] }
		expect(assertUSyncAnswer(reply({ type: 'result' }, [usync])).list).toEqual([
			{ id: '1@s.whatsapp.net', contact: false }
		])
	})
})
