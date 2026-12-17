import { createCatalogWorkerHandler } from './protocol.js'

const handle = createCatalogWorkerHandler(reply => self.postMessage(reply))
self.addEventListener('message', event => handle(event.data))
