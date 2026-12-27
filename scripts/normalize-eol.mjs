#!/usr/bin/env node
// 将仓库内所有被 git 跟踪的文本文件统一为 UTF-8 无 BOM + CRLF + 无末尾换行。
// 二进制文件（图片、字体等）不参与，保证本地与云端逐字节一致。
// 用法: node scripts/normalize-eol.mjs [--check]

import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { extname } from 'node:path'

const BINARY_EXTENSIONS = new Set([
	'.png', '.jpg', '.jpeg', '.gif', '.ico', '.webp', '.bmp', '.avif', '.tif', '.tiff',
	'.ttf', '.otf', '.woff', '.woff2', '.eot', '.pdf', '.zip', '.gz', '.7z', '.rar',
	'.mp3', '.mp4', '.wav', '.ogg', '.webm', '.mov', '.wasm', '.exe', '.dll',
])

const checkOnly = process.argv.includes('--check')
const listed = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 })
const files = listed.split('\0').filter(Boolean)
const decoder = new TextDecoder('utf-8', { fatal: true })
let changed = 0
let skipped = 0

for (const file of files) {
	if (BINARY_EXTENSIONS.has(extname(file).toLowerCase())) continue
	let raw
	try {
		raw = readFileSync(file)
	} catch {
		continue
	}
	// 含 NUL 字节的按二进制处理，不碰
	if (raw.includes(0)) continue
	let text
	try {
		text = decoder.decode(raw)
	} catch {
		skipped++
		continue
	}
	// 去 BOM；换行统一成 LF；去掉文件末尾所有换行；再统一成 CRLF
	text = text.replace(/^\uFEFF/, '')
	text = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').replace(/\n/g, '\r\n')
	const out = Buffer.from(text, 'utf8')
	if (Buffer.compare(raw, out) === 0) continue
	changed++
	if (checkOnly) console.log(`需规范化 ${file}`)
	else {
		writeFileSync(file, out)
		console.log(`已规范化 ${file}`)
	}
}

console.log(`\n共 ${files.length} 个跟踪文件：${checkOnly ? '需规范化' : '已规范化'} ${changed} 个，非 UTF-8 跳过 ${skipped} 个。`)
if (checkOnly && changed > 0) process.exitCode = 1