"""Run tela RelayVSR x2 while retaining the source video's audio packets."""
from __future__ import annotations

import hashlib
import json
import os
from fractions import Fraction
from pathlib import Path
import shutil
import subprocess
import time
from typing import Any

from tools.base_tool import BaseTool, ToolResult, ToolRuntime, ToolStability, ToolStatus, ToolTier
from tools.video.tela_video import _executable, _roots

RELAY_MODEL = 'relayvsr_x2_lightx2v_int8_convrot.safetensors'
RELAY_VAE = 'relayvsr_flash_vae_x2_fp32.safetensors'


def _relay_files() -> tuple[Path | None, Path | None]:
    model = next((root / 'diffusion_models' / RELAY_MODEL for root in _roots() if (root / 'diffusion_models' / RELAY_MODEL).is_file()), None)
    vae = next((root / 'vae' / RELAY_VAE for root in _roots() if (root / 'vae' / RELAY_VAE).is_file()), None)
    return model, vae


def _run_tela(args: list[str], timeout: float) -> subprocess.CompletedProcess[str]:
    return subprocess.run(args, capture_output=True, text=True, errors='replace', timeout=timeout, check=False,
                          env={**os.environ, 'TELA_OFFLINE': '1'})


def _probe(path: Path) -> dict[str, Any]:
    result = subprocess.run(['ffprobe', '-v', 'error', '-show_entries',
        'stream=codec_type,width,height,nb_frames,r_frame_rate,start_time:format=duration', '-of', 'json', str(path)],
        capture_output=True, text=True, errors='replace', timeout=30, check=False)
    if result.returncode: raise ValueError(f'ffprobe failed for {path.name}: {result.stderr[-500:]}')
    data = json.loads(result.stdout)
    video = next((s for s in data.get('streams', []) if s.get('codec_type') == 'video'), None)
    audio = next((s for s in data.get('streams', []) if s.get('codec_type') == 'audio'), None)
    if not video: raise ValueError('video stream not found')
    try:
        return {'width':int(video['width']), 'height':int(video['height']), 'frames':int(video['nb_frames']),
                'fps':str(Fraction(video['r_frame_rate'])), 'audio':bool(audio),
                'audio_start':float(audio.get('start_time', 0)) if audio else None,
                'duration':float(data['format']['duration'])}
    except (KeyError, TypeError, ValueError, ZeroDivisionError) as exc:
        raise ValueError(f'Cannot resolve media dimensions, frames, fps or timing: {exc}') from exc


def _audio_hash(path: Path) -> str:
    result = subprocess.run(['ffmpeg', '-v', 'error', '-i', str(path), '-map', '0:a:0', '-c', 'copy',
        '-f', 'hash', '-hash', 'sha256', '-'], capture_output=True, text=True, errors='replace', timeout=120, check=False)
    if result.returncode or not result.stdout.strip().startswith('SHA256='):
        raise ValueError(f'Cannot hash original audio packets in {path.name}')
    return result.stdout.strip().split('=', 1)[1].lower()


def _file_hash(path: Path) -> str:
    digest=hashlib.sha256()
    with path.open('rb') as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b''): digest.update(block)
    return digest.hexdigest()


class TelaRelayVSR(BaseTool):
    name = 'tela_relayvsr'
    version = '0.1.0'
    tier = ToolTier.ENHANCE
    capability = 'enhancement'
    provider = 'tela'
    runtime = ToolRuntime.LOCAL_GPU
    stability = ToolStability.EXPERIMENTAL
    capabilities = ['video_upscale']
    agent_skills = ['tela', 'ffmpeg']
    install_instructions = 'Install tela, FFmpeg, ffprobe, RelayVSR x2 and its matching VAE in configured local model roots.'
    input_schema = {'type':'object', 'required':['input_path','output_path','project_dir'], 'properties':{
        'input_path':{'type':'string'}, 'output_path':{'type':'string'}, 'project_dir':{'type':'string'},
        'timeout_seconds':{'type':'number','default':7200}}}

    def get_status(self) -> ToolStatus:
        model, vae = _relay_files()
        return ToolStatus.AVAILABLE if _executable() and shutil.which('ffmpeg') and shutil.which('ffprobe') and model and vae else ToolStatus.UNAVAILABLE

    def execute(self, inputs: dict[str, Any]) -> ToolResult:
        start=time.monotonic()
        try:
            if not all(inputs.get(k) for k in ('input_path','output_path','project_dir')):
                return ToolResult(success=False,error='input_path, output_path and project_dir are required')
            project=Path(str(inputs['project_dir'])).resolve()
            source=Path(str(inputs['input_path'])).resolve()
            target=Path(str(inputs['output_path'])).resolve()
            if not project.is_dir() or not source.is_file() or not source.is_relative_to(project):
                return ToolResult(success=False,error='input must be an existing file inside project_dir')
            if not target.is_relative_to(project) or target == source or target.suffix.lower() != '.mp4':
                return ToolResult(success=False,error='output must be a different MP4 path inside project_dir')
            raw=target.with_name(target.stem+'.relayvsr-raw.mp4')
            if target.exists() or raw.exists(): return ToolResult(success=False,error='output or intermediate already exists')
            if self.get_status() != ToolStatus.AVAILABLE:
                return ToolResult(success=False,error='RelayVSR prerequisites unavailable: '+self.install_instructions)
            timeout=inputs.get('timeout_seconds',7200)
            if isinstance(timeout,bool) or not isinstance(timeout,(int,float)) or timeout <= 0:
                return ToolResult(success=False,error='timeout_seconds must be positive')
            original=_probe(source)
            if not original['audio']: return ToolResult(success=False,error='source audio is required for this comparison')
            source_sha=_file_hash(source)
            source_audio=_audio_hash(source)
            model,vae=_relay_files()
            model_sha=_file_hash(model)
            vae_sha=_file_hash(vae)
            target.parent.mkdir(parents=True,exist_ok=True)
            args=[str(_executable()),'render','-i',str(source),'--upscaler','relayvsr:x2','-o',str(raw)]
            completed=_run_tela(args,float(timeout))
            if completed.returncode:
                return ToolResult(success=False,error=f'tela RelayVSR exited {completed.returncode}: {(completed.stderr or completed.stdout)[-3000:]}')
            if not raw.is_file() or raw.stat().st_size == 0:
                return ToolResult(success=False,error='tela did not produce a non-empty RelayVSR output')
            upscaled=_probe(raw)
            if (upscaled['width'],upscaled['height'],upscaled['frames'],upscaled['fps']) != (original['width']*2,original['height']*2,original['frames'],original['fps']):
                return ToolResult(success=False,error='RelayVSR output geometry, frame count or fps does not match 2x source')
            remux=subprocess.run(['ffmpeg','-v','error','-n','-i',str(raw),'-i',str(source),'-map','0:v:0','-map','1:a:0',
                                  '-c','copy','-movflags','+faststart',str(target)],capture_output=True,text=True,errors='replace',timeout=120,check=False)
            if remux.returncode: return ToolResult(success=False,error=f'Audio remux failed: {remux.stderr[-1000:]}')
            final=_probe(target)
            final_audio=_audio_hash(target)
            if not final['audio'] or source_audio != final_audio or abs(final['audio_start']-original['audio_start']) > 1/32000 or abs(final['duration']-original['duration']) > 1/24:
                return ToolResult(success=False,error='Output audio packets or timing do not match the original')
            if (final['width'],final['height'],final['frames'],final['fps']) != (upscaled['width'],upscaled['height'],upscaled['frames'],upscaled['fps']):
                return ToolResult(success=False,error='Remux output geometry, frames or fps changed')
            if _file_hash(source) != source_sha: return ToolResult(success=False,error='Source changed during processing')
            return ToolResult(success=True,artifacts=[str(target)],model=RELAY_MODEL,duration_seconds=round(time.monotonic()-start,2),
                data={'output_path':str(target),'intermediate_path':str(raw),'source_sha256':source_sha,'output_sha256':_file_hash(target),
                      'model_path':str(model),'model_sha256':model_sha,'vae_path':str(vae),'vae_sha256':vae_sha,
                      'source_audio_sha256':source_audio,'output_audio_sha256':final_audio,**final})
        except (OSError,ValueError,subprocess.TimeoutExpired,json.JSONDecodeError) as exc:
            return ToolResult(success=False,error=f'RelayVSR failed: {exc}')
