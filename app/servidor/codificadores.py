# Lua · el codificador de H.264 por CPU según lo que traiga el ffmpeg.
# Lua no lleva ffmpeg dentro: usa el que haya en el PC (el de winget, Gyan, con libx264) o uno propio en app\ffmpeg\bin si
# algún día se reparte. Un ffmpeg con licencia LGPL no trae libx264 ni libx265 (son GPL). Medido con el de BtbN
# n8.1 LGPL: H.264 por CPU sale con libopenh264 o con h264_mf (Media Foundation), NVENC va igual, y HEVC por CPU no tiene
# salida fiable (libkvazaar se cae y hevc_mf falla sin la extensión HEVC de Windows). Por eso HEVC por CPU se queda en libx265.
# La prueba en un Windows vacío enseñó que sin NVIDIA no se preparaba ningún vídeo. Aquí se sabe si hay NVENC de verdad
# (probándolo, que el ffmpeg lo lleve no dice nada de la tarjeta) y qué codificador de CPU funciona. El vídeo HDR va por CPU a
# AV1 de 10 bits si el ffmpeg no trae libx265 (el de la instalación, LGPL). LUA_SIN_NVIDIA=1 hace de PC sin NVIDIA.
import os, subprocess, functools

@functools.lru_cache(maxsize=None)
def _codificadores():
    try:
        r = subprocess.run(["ffmpeg", "-hide_banner", "-encoders"], capture_output=True, text=True, encoding="utf-8", errors="replace", timeout=20)
        return r.stdout
    except Exception:
        return ""

def tiene(nombre): return f" {nombre} " in _codificadores()

@functools.lru_cache(maxsize=None)
def _funciona(*args):
    try:
        return subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=s=640x360:r=30:d=0.3", "-pix_fmt", "yuv420p", *args, "-f", "null", "-"],
                              capture_output=True, timeout=30, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0)).returncode == 0
    except Exception:
        return False

def hay_nvenc():
    if os.environ.get("LUA_SIN_GPU") or os.environ.get("LUA_SIN_NVIDIA"): return False
    return _funciona("-c:v", "h264_nvenc")

@functools.lru_cache(maxsize=None)
def _modo():
    if tiene("libx264") or not _codificadores(): return "x264"
    if tiene("h264_mf") and _funciona("-c:v", "h264_mf"): return "mf"          # un Windows N no trae Media Foundation
    if tiene("libopenh264"): return "openh264"
    return "x264"          # sin ninguno el error dirá que falta libx264

def h264_codigo(preset="veryfast"):
    """El codificador de H.264 por CPU, sin la calidad. libx264 va con perfil high"""
    m = _modo()
    if m == "mf": return ["-c:v", "h264_mf"]
    if m == "openh264": return ["-c:v", "libopenh264"]
    return ["-c:v", "libx264", "-preset", preset, "-profile:v", "high"]

def h264_calidad(crf=20):
    """La calidad con la escala del CRF de x264 (menos es mejor, 16 a 28)"""
    m = _modo()
    if m == "mf": return ["-rate_control", "quality", "-quality", str(max(1, min(100, int(round(100 - (crf - 14) * 3)))))]   # 16 es 94, 23 es 73, 28 es 58
    if m == "openh264": return ["-rc_mode", "off"]     # cuantizador fijo. Con «quality» salía a 2,4 Mb/s en 1080p
    return ["-crf", str(crf)]

def h264_cpu(crf=20, preset="veryfast", tasa=False):
    """Codificador y calidad juntos. Con tasa=True no pone la calidad, porque quien llama fija los megabits con -b:v"""
    return h264_codigo(preset) + ([] if tasa else h264_calidad(crf))

def diez_bits_codigo(preset="veryfast"):
    """El codificador de 10 bits por CPU para el HDR, sin la calidad"""
    if tiene("libx265") or not tiene("libsvtav1"): return ["-c:v", "libx265", "-x265-params", "log-level=error", "-preset", preset]
    return ["-c:v", "libsvtav1", "-preset", "9"]

def diez_bits_calidad(q): return ["-crf", str(q if tiene("libx265") or not tiene("libsvtav1") else q + 6)]   # la escala de AV1 va más arriba

def hay_h264_cpu(): return tiene("libx264") or tiene("h264_mf") or tiene("libopenh264")
