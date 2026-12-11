import { parentPort, workerData } from 'node:worker_threads'
import { raw } from 'jq-wasm/inline'

const { input, filter, flags } = workerData as { input: string; filter: string; flags: string[] }
raw(input, filter, flags).then(
  (result) => parentPort?.postMessage({ stdout: result.stdout, stderr: result.stderr, exitCode: result.exitCode }),
  (error: unknown) =>
    parentPort?.postMessage({ stdout: '', stderr: error instanceof Error ? error.message : String(error), exitCode: 5 })
)
