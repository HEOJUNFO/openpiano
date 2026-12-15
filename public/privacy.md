---
title: Privacy Policy — OpenPiano
description: Local-first privacy policy for OpenPiano. MIDI files, audio synthesis, and 4K video exports remain completely on your device.
canonical: https://openpiano.net/privacy
site_type: app
updated: 2026-12-15
---

# Privacy Policy — OpenPiano

_Effective December 15, 2026_

OpenPiano is built on a local-first architecture: MIDI parsing, fingering planning, 48 kHz Web Audio synthesis, and 4K video export happen exclusively inside your browser.

## 1. MIDI Files and Video Exports Stay Local

When you open or drag-and-drop a Standard MIDI File (`.mid`, `.midi`, `.kar`), OpenPiano reads it directly in browser memory and processes it in a local Web Worker. Neither your MIDI files nor any MP4/WebM videos you export are uploaded to OpenPiano servers or shared with third parties.

## 2. No Tracking Cookies or Ad Scripts

OpenPiano does not require accounts, sets zero advertising or tracking cookies, and serves all application bundles, fonts, 3D stage assets, classical MIDI files, and piano audio samples from the same origin (`openpiano.net`).

## 3. Standard Edge Hosting Logs & Cookieless Analytics

OpenPiano is served via Vercel's global edge CDN and uses Vercel Web Analytics for aggregate, cookieless pageview counts without personal profiles or cross-site tracking. Standard HTTP delivery logs (request path, timestamp, status code, user agent, IP address) may also be processed temporarily by the hosting provider for reliability, caching, and abuse prevention.

## 4. WebMCP and Local MCP Connections

In-browser WebMCP tools execute strictly inside your active tab. When you explicitly opt into connecting a hosted tab to a local MCP server (`?mcp=1`), the tab communicates only over loopback (`ws://127.0.0.1:4177/ws`) on your own machine.

## 5. Contact

Questions about privacy can be sent via [github.com/qiao](https://github.com/qiao), [x.com/xueqiaoxu](https://x.com/xueqiaoxu), or [https://openpiano.net/contact](https://openpiano.net/contact).
