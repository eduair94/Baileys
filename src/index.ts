import makeWASocket from './Socket/index'

export * from '../WAProto/index.js'
export * from './Utils/index'
export * from './Types/index'
export * from './Defaults/index'
export * from './WABinary/index'
export * from './WAM/index'
export * from './WAUSync/index'
// Consumers that probe a persisted-query doc_id before adopting it (see
// setUserPictureInfoQueryId) need the same helper the sockets send, so the
// probe cannot drift from the real wire query.
export { executeWMexQuery } from './Socket/mex'
// Same reason for the existence query: a UsyncQuery doc_id probe builds and
// reads the query with the functions onWhatsAppMex uses.
export {
	buildContactMexVariables,
	CONTACT_MEX_MAX_BATCH,
	type ContactMexInput,
	type ContactMexLookup,
	type ContactMexResolution,
	readContactMexInput,
	resolveContactMexRows
} from './Socket/contact-mex'

export type WASocket = ReturnType<typeof makeWASocket>
export { makeWASocket }
export default makeWASocket
