import { buildEnglishDirectory } from './englishDirectory.js'

buildEnglishDirectory().then(
  directory => self.postMessage(directory),
  () => self.postMessage(null),
)
