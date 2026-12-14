import { defineConfig } from 'vitepress'
import { readFileSync } from 'node:fs'

const version = JSON.parse(readFileSync('../../package.json', 'utf8')).version
const group = (text, pages) => ({
  text, items: Object.entries(pages).map(([link, text]) => ({ text, link: '/' + link }))
})
export default defineConfig({
  title: 'SlideVideo Docs',
  description: 'Build interactive, web-native videos for playable docs, walkthroughs and explainers with SlideVideo. Export up to 4K MP4.',
  head: [['link', { rel: 'icon', href: '/logo.svg' }]],
  sitemap: { hostname: 'https://docs.slidevideo.dev' },
  appearance: {initialValue: 'dark'},
  themeConfig: {
    logo: '/logo.svg',
    search: { provider: 'local' },
    nav: [
      { text: 'Guides', link: '/start' },
      { text: 'CLI reference', link: '/reference/cli' },
      { text: 'Format v1.0', link: 'https://webvideo.dev/spec' },
      { text: 'Examples', link: 'https://slidevideo.dev/examples.html' },
      { text: 'v' + version, link: 'https://slidevideo.dev/changelog.html#version-' + version }
    ],
    socialLinks: [{ icon: 'github', link: 'https://github.com/bitbeamer/slidevideo' }],
    sidebar: [
      group('Get started', {start:'Build playable docs', setup:'Install and configure'}),
      group('Choose a source', {flows:'Walk through a web app', diagrams:'Explain a diagram', decks:'Narrate a deck'}),
      group('Author a video', {storyboard:'Write a storyboard', preview:'Preview and record', narration:'Voices and alignment', effects:'Time visual effects'}),
      group('Publish', {web:'Host and embed a player', video:'Export MP4 and captions', automation:'Coding agents and CI'}),
      group('Reference', {'reference/cli':'CLI options', 'reference/storyboard':'Storyboard YAML', 'reference/decks':'Deck compatibility', 'reference/production':'Production workflow', troubleshooting:'Troubleshooting'})
    ],
    footer: { message: '<a href="https://slidevideo.dev/">SlideVideo</a> · <a href="https://slidevideo.dev/privacy.html">Privacy</a> · <a href="https://slidevideo.dev/impressum.html">Imprint</a>' }
  }
})
