// How many pixels a terminal cell really is. The picture is drawn at 10 pixels a column; a terminal with smaller cells
// (a screen that is not a high-density one) shrinks it, and sampling drops the thin strokes: letters lose their feet.
// Claude Code does not say, so the terminal is asked: its window size carries the pixels as well as the cells.
const SCRIPT = [
  'import fcntl,os,struct,subprocess,termios',
  'p=os.getppid()',
  'for _ in range(8):',
  " o=subprocess.run(['ps','-o','ppid=,tty=','-p',str(p)],capture_output=True,text=True).stdout.split()",
  ' if len(o)<2: break',
  " if o[1] not in ('?','??'):",
  "  r,c,x,y=struct.unpack('HHHH',fcntl.ioctl(os.open('/dev/'+o[1],os.O_RDONLY|os.O_NOCTTY),termios.TIOCGWINSZ,bytes(8)))",
  '  if r and c and x and y: print(x//c,y//r)',
  '  break',
  ' p=int(o[0])',
].join('\n')

export function parseCell(text) {
  const m = /^(\d+) (\d+)\s*$/.exec(String(text || ''))
  const w = m ? Number(m[1]) : 0
  const h = m ? Number(m[2]) : 0
  // anything outside this is not a text cell: better to leave the picture as it is
  return w >= 4 && w <= 64 && h >= 8 && h <= 128 ? { w, h } : null
}

// A Mac without the developer tools has a stand-in for python3 that opens an installer: it is not to be run there
async function installerWouldOpen($) {
  try {
    return (await $.process.run(['xcode-select', '-p'], { timeoutMs: 4000 })).exitCode !== 0
  } catch (err) {
    return false // there is no xcode-select: not a Mac
  }
}

// null when it cannot be told (no python3, no terminal, one that reports no pixels)
export async function readCell($) {
  try {
    if (await installerWouldOpen($)) return null
    const out = await $.process.run(['python3', '-I', '-c', SCRIPT], { timeoutMs: 4000 })
    return out && out.exitCode === 0 ? parseCell(out.stdout) : null
  } catch (err) {
    return null
  }
}
