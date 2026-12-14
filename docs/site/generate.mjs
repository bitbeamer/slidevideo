import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

for (const dir of ['reference', 'public']) mkdirSync(dir, { recursive: true })
copyFileSync('../../assets/logo.svg', 'public/logo.svg')
for (const name of ['decks', 'production', 'storyboard']) {
  const source = readFileSync('../../skills/slidevideo/references/' + name + '.md', 'utf8')
  writeFileSync('reference/' + name + '.md', source.replaceAll('../../../schemas/storyboard.v1.json', 'https://slidevideo.dev/schemas/storyboard.v1.json'))
}
const sections = ['','setup','init','skill'].map(command => {
  const help = execFileSync(process.execPath, ['../../dist/cli.js', ...command ? [command] : [], '--help'], {encoding:'utf8'})
  return '## ' + (command || 'Commands and shared options') + '\n\n```text\n' + help.trimEnd() + '\n```'
})
writeFileSync('reference/cli.md', '# CLI reference\n\nRun `slidevideo --version` to check your installed version and `slidevideo --help` for its options.\n\n' + sections.join('\n\n') + '\n')
