import { readFile, writeFile, readdir } from 'node:fs/promises'
const html = await readFile('dist/index.html', 'utf8')
const models = {}
for (const file of await readdir('public/models')) {
  if (file.endsWith('.glb')) models[file] = (await readFile('public/models/' + file)).toString('base64')
}
if (Object.keys(models).length < 4) throw Error('Missing Blender assets')
const notices = await Promise.all(
  ['three', 'lucide', '@fontsource/barlow', '@fontsource/barlow-condensed', '@fontsource/rajdhani'].map(
    async (name) => name + '\n' + (await readFile('node_modules/' + name + '/LICENSE', 'utf8'))
  )
)
const licenses = notices.join('\n\n').replaceAll('--', '- -')
const standalone = html.replace(
  '</head>',
  () => '<!--\n' + licenses + '\n--><script>window.APEX_MODELS=' + JSON.stringify(models) + '</script></head>'
)
await writeFile('dist/index.html', standalone)
console.log('Standalone game ready, ' + (standalone.length / 1048576).toFixed(1) + ' MB.')
