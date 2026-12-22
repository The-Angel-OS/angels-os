import { sandboxCycle } from '../src/services/sandboxCycle'
const result = await sandboxCycle(process.argv.at(-1) || '')
console.log('Sandbox rehearsal', JSON.stringify(result))
if (!result.providerVerified) process.exitCode = 1
