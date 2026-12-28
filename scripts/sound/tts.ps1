# リーチの声のもとになる音声を、このPCの読み上げの声（Windows 標準）で作る。
#   使い方: powershell -NoProfile -ExecutionPolicy Bypass -File scripts\sound\tts.ps1
#   できたもの: scripts\sound\raw\<声>-<言い方>.wav
# このあと make-riichi-sound.py が、効果音と重ねて public\sounds に書き出す。
$ErrorActionPreference = 'Stop'
$out = Join-Path $PSScriptRoot 'raw'
New-Item -ItemType Directory -Force $out | Out-Null

Add-Type -AssemblyName System.Runtime.WindowsRuntime
[Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime] | Out-Null
[Windows.Media.SpeechSynthesis.SpeechSynthesisStream, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime] | Out-Null

$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
  })[0]
function Wait-WinRt($op, $type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  $task.Wait(-1) | Out-Null
  $task.Result
}

# 言い方（名前, 高さ, 速さ, 読ませる文字）
$styles = @(
  @('plain', '+0%', '+0%', 'リーチ！'),
  @('high', '+18%', '-8%', 'リーチ！'),
  @('long', '+18%', '-8%', 'リーーチ！'),
  @('shout', '+30%', '+0%', 'リーチッ！')
)

$synth = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
foreach ($voice in [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices) {
  if ($voice.Language -ne 'ja-JP') { continue }
  $short = ($voice.DisplayName -replace 'Microsoft ', '').ToLower()
  $synth.Voice = $voice
  foreach ($s in $styles) {
    $ssml = '<speak version="1.0" xmlns="http://www.w3.org/2001/10/synthesis" xml:lang="ja-JP"><prosody pitch="' + $s[1] + '" rate="' + $s[2] + '" volume="x-loud">' + $s[3] + '</prosody></speak>'
    $stream = Wait-WinRt ($synth.SynthesizeSsmlToStreamAsync($ssml)) ([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
    $reader = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($stream)
    $path = Join-Path $out ($short + '-' + $s[0] + '.wav')
    $file = [System.IO.File]::Create($path)
    $reader.CopyTo($file)
    $file.Close()
    $reader.Close()
    Write-Output ($short + '-' + $s[0] + '.wav  ' + (Get-Item $path).Length + ' bytes')
  }
}
