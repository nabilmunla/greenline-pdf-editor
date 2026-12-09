// An error whose message people read (in the interface language) and whose English id the window
// still tests (doc.ts: /could not be opened again/ and the like on String(e)). The engine sends the
// id with the answer when the language is not English; rpc.ts puts it into String(error).
export const withId = (message: string, id: string): Error => Object.assign(new Error(message), { en: id });
