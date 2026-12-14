import { defineConfig } from 'vitepress'
import { readFileSync } from 'node:fs'

const version = JSON.parse(readFileSync('../../package.json', 'utf8')).version
const group = (text, pages) => ({
  text, items: Object.entries(pages).map(([link, text]) => ({ text, link: '/' + link }))
})
export default defineConfig({
  title: 'SlideVideo Docs',
  description: 'Create narrated videos and interactive presentations with the SlideVideo CLI.',
  head: [['link', { rel: 'icon', href: '/logo.svg' }]],
  sitemap: { hostname: 'https://docs.slidevideo.dev' },
  appearance: {initialValue: 'dark'},
  themeConfig: {
    logo: '/logo.svg',
    search: { provider: 'local' },
    nav: [
      { text: 'Guides', link: '/start' },
      { text: 'CLI reference', link: '/reference/cli' },
      { text: 'Examples', link: 'https://slidevideo.dev/examples.html' },
      { text: 'v' + version, link: 'https://slidevideo.dev/changelog.html#version-' + version }
    ],
    socialLinks: [{ icon: 'github', link: 'https://github.com/bitbeamer/slidevideo' }],
    sidebar: [
      group('Get started', {start:'Your first video', setup:'Install and configure', decks:'Use an existing deck'}),
      group('Author a presentation', {storyboard:'Write a storyboard', preview:'Preview and record', narration:'Voices and alignment', effects:'Time visual effects', flows:'Record a web app'}),
      group('Publish', {video:'Export MP4 and captions', web:'Host and embed a player', automation:'Coding agents and CI'}),
      group('Reference', {'reference/cli':'CLI options', 'reference/storyboard':'Storyboard YAML', 'reference/decks':'Deck compatibility', 'reference/production':'Production workflow', troubleshooting:'Troubleshooting'})
    ],
    footer: { message: '<a href="https://slidevideo.dev/">SlideVideo</a> · <a href="https://slidevideo.dev/privacy.html">Privacy</a> · <a href="https://slidevideo.dev/impressum.html">Imprint</a>' }
  }
})
