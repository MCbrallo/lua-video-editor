# Lua · cambiar un archivo por otro en Windows. Sin nada pesado: lo usan el servidor y los procesos que lanza.
import os, time


def cambiar(tmp, f, da_igual=False):
    """os.replace con paciencia. Windows no deja cambiar un archivo que otro está leyendo (el propio servidor, el antivirus, Drive, una copia).
    Con da_igual, si no hay manera se tira el nuevo y se sigue. Es para lo que solo enseña el avance, que no puede echar abajo un trabajo"""
    for k in range(40):
        try: os.replace(tmp, f); return True
        except PermissionError:
            if k == (9 if da_igual else 39): break
            time.sleep(0.05)
    if not da_igual: os.replace(tmp, f); return True
    try: os.unlink(tmp)
    except OSError: pass
    return False


def quitar(f, da_igual=True):
    """Borrar un archivo, con la misma paciencia"""
    for k in range(40):
        try: os.unlink(f); return True
        except FileNotFoundError: return True
        except PermissionError: time.sleep(0.05)
    if not da_igual: os.unlink(f)
    return False
