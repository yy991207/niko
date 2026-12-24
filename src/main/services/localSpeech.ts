import { execFile } from 'node:child_process'
import { rmSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { randomUUID } from 'node:crypto'
import { promisify } from 'node:util'
import type { AudioReadyPayload } from '@shared/schemas/ipc'

const execFileAsync = promisify(execFile)

// 语速倍率（0.8~1.5）映射到 Windows 朗读引擎的 Rate（-10 慢 ~ 10 快）
function toWindowsRate(rate: number): number {
  return Math.max(-10, Math.min(10, Math.round((rate - 1) * 12)))
}

// PowerShell 脚本参数用 Base64 传入，避免文本里的引号与换行破坏脚本
export async function synthesizeLocalSpeech(
  text: string,
  rate: number,
  blockId: string | null,
  section: string | null
): Promise<AudioReadyPayload> {
  const wavPath = join(tmpdir(), `tutor-huihui-${randomUUID()}.wav`)
  const encodedText = Buffer.from(text, 'utf-8').toString('base64')
  const script = [
    'Add-Type -AssemblyName System.Speech',
    '$synth = New-Object System.Speech.Synthesis.SpeechSynthesizer',
    '$synth.SelectVoice("Microsoft Huihui Desktop")',
    `$synth.Rate = ${toWindowsRate(rate)}`,
    `$text = [System.Text.Encoding]::UTF8.GetString([System.Convert]::FromBase64String("${encodedText}"))`,
    `$synth.SetOutputToWaveFile("${wavPath.replace(/\\/g, '\\\\')}")`,
    '$synth.Speak($text)',
    '$synth.Dispose()',
  ].join('; ')

  try {
    await execFileAsync('powershell.exe', ['-NoProfile', '-Command', script], { timeout: 30000 })
    return {
      audio_id: randomUUID(),
      block_id: blockId,
      section,
      mime_type: 'audio/wav',
      data_base64: (await readFile(wavPath)).toString('base64'),
      rate,
      source: 'temp',
    }
  } finally {
    rmSync(wavPath, { force: true })
  }
}
