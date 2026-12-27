import { replayLap } from '../src/racing/replayLap'

/** Reads {track, replay} from standard input and writes a verdict. Any other outcome is a failed exit code. */
const chunks: Buffer[] = []
for await (const chunk of process.stdin) chunks.push(chunk)
const { track, replay } = JSON.parse(Buffer.concat(chunks).toString('utf8'))
process.stdout.write(JSON.stringify(replayLap(track, replay)))
