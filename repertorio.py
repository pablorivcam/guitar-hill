#!/usr/bin/env python3
"""Repertorio de Guitar Hill.

Lee la carpeta songs/ (cada subcarpeta es un tema) y genera songs/songs.json, la lista que usa el juego.

    python3 repertorio.py            actualiza la lista
    python3 repertorio.py --jugar    abre el juego en http://localhost:8080 y actualiza la lista en cada recarga
"""
import base64
import hashlib
import json
import os
import re
import subprocess
import sys
import unicodedata
from datetime import date, datetime
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote

RAIZ = Path(__file__).resolve().parent
CANCIONES = RAIZ / 'songs'
IMAGENES = {'.jpg', '.jpeg', '.png', '.webp'}
CAMPOS = {'titulo': str, 'artista': str, 'bpm': (int, float), 'offset': (int, float), 'final': (int, float), 'orden': (int, float), 'fecha': str}


def natural(ruta):
    """Ordena 2.jpg antes que 10.jpg."""
    return [(0, int(t), '') if t.isdigit() else (1, 0, t) for t in re.split(r'(\d+)', ruta.name.lower()) if t]


def identificador(nombre):
    plano = unicodedata.normalize('NFKD', nombre).encode('ascii', 'ignore').decode().lower()
    return re.sub(r'[^a-z0-9]+', '-', plano).strip('-') or 'tema'


def direccion(ruta):
    # ?v= cambia con el contenido: al sustituir un archivo, el navegador no reutiliza el que tenía guardado
    return quote(ruta.relative_to(RAIZ).as_posix()) + '?v=' + hashlib.sha256(ruta.read_bytes()).hexdigest()[:8]


def etiqueta(mp3):
    """Título y artista de la etiqueta ID3v2, para que el juego no tenga que descargar el MP3."""
    with mp3.open('rb') as f:
        cab = f.read(10)
        if len(cab) < 10 or cab[:3] != b'ID3' or cab[3] not in (3, 4):
            return {}
        siete = lambda b: b[0] << 21 | b[1] << 14 | b[2] << 7 | b[3]
        datos = f.read(siete(cab[6:10]))
    p, res = 0, {}
    if cab[5] & 0x40 and len(datos) > 4:
        p = siete(datos) if cab[3] == 4 else int.from_bytes(datos[:4], 'big') + 4
    while p + 10 < len(datos) and datos[p:p + 4].isalnum():
        n = siete(datos[p + 4:p + 8]) if cab[3] == 4 else int.from_bytes(datos[p + 4:p + 8], 'big')
        campo, t = {b'TIT2': 'titulo', b'TPE1': 'artista'}.get(datos[p:p + 4]), datos[p + 10:p + 10 + n]
        if campo and len(t) > 1:
            cod = {0: 'latin-1', 1: 'utf-16', 2: 'utf-16-be'}.get(t[0], 'utf-8')
            texto = t[1:].decode(cod, 'ignore').split('\0')[0].strip()
            if texto:
                res[campo] = texto
        p += 10 + n
    return res


def antiguedad(carpeta, fecha=None):
    """Momento por el que se ordena el tema: su "fecha" o, si no la tiene, cuándo entró en el repositorio."""
    if fecha:
        return datetime.combine(date.fromisoformat(fecha), datetime.min.time()).timestamp()
    try:
        r = subprocess.run(['git', 'log', '--diff-filter=A', '--no-renames', '--format=%at', '--', str(carpeta)], cwd=RAIZ, capture_output=True, text=True)
        return min(map(int, r.stdout.split()), default=float('inf'))
    except OSError:
        return float('inf')  # sin git: detrás de los que tienen fecha


def leer_tema(carpeta):
    archivos = sorted((a for a in carpeta.iterdir() if a.is_file() and not a.name.startswith('.')), key=natural)
    mp3 = [a for a in archivos if a.suffix.lower() == '.mp3']
    midi = [a for a in archivos if a.suffix.lower() in ('.mid', '.midi')]
    if not mp3 or not midi:
        raise ValueError('falta ' + ' y '.join(n for n, l in (('el MP3', mp3), ('el MIDI', midi)) if not l))
    avisos = []
    if len(mp3) > 1:
        avisos.append(f'hay varios MP3; uso {mp3[0].name}')
    if len(midi) > 1:
        avisos.append(f'hay varios MIDI; uso {midi[0].name}')
    with mp3[0].open('rb') as f:
        inicio = f.read(12)
    if inicio[4:8] == b'ftyp' or inicio[:4] in (b'OggS', b'RIFF', b'fLaC', b'\x1aE\xdf\xa3'):
        avisos.append(f'{mp3[0].name} no es un MP3 de verdad y puede no sonar en algunos navegadores; vuelve a exportarlo como MP3')
    raras = [a.name for a in archivos if a.suffix.lower() in ('.heic', '.heif', '.tif', '.tiff', '.avif', '.gif')]
    if raras:
        avisos.append('imágenes no compatibles (usa JPG, PNG o WebP): ' + ', '.join(raras))

    # La portada va primero: es la miniatura del repertorio y abre el carrusel
    imagenes = [a for a in archivos if a.suffix.lower() in IMAGENES]
    portadas = [a for a in imagenes if a.stem.lower() == 'portada']
    if len(portadas) > 1:
        portadas.sort(key=lambda a: a.suffix.lower() != '.png')
        avisos.append(f'hay varias portadas; uso {portadas[0].name}')
    if imagenes and not portadas:
        avisos.append(f'no hay portada.png; uso {imagenes[0].name} como portada')
    imagenes = portadas + [a for a in imagenes if a not in portadas]

    datos, ficha = {}, carpeta / 'cancion.json'
    if ficha.exists():
        try:
            datos = json.loads(ficha.read_text(encoding='utf-8-sig'))
        except json.JSONDecodeError as e:
            raise ValueError(f'cancion.json tiene un error en la línea {e.lineno}') from None
        if not isinstance(datos, dict):
            raise ValueError('cancion.json debe ser un objeto { ... }')
        for campo, tipo in CAMPOS.items():
            if campo in datos and (isinstance(datos[campo], bool) or not isinstance(datos[campo], tipo)):
                raise ValueError(f'"{campo}" no es válido en cancion.json')
        try:
            date.fromisoformat(datos.get('fecha', '2000-01-01'))
        except ValueError:
            raise ValueError('"fecha" debe ser como "2024-05-31" en cancion.json') from None

    # Copia en base64 para alojamientos que no sirven archivos .mid
    copia, texto = midi[0].with_name(midi[0].name + '.json'), json.dumps([base64.b64encode(midi[0].read_bytes()).decode()])
    if not copia.exists() or copia.read_text() != texto:
        copia.write_text(texto)

    tema = {'id': identificador(carpeta.name), 'carpeta': carpeta.name}
    tema.update(etiqueta(mp3[0]))
    tema.update({c: datos[c] for c in CAMPOS if c in datos})
    tema.update(audio=direccion(mp3[0]), midi=direccion(midi[0]), imagenes=[direccion(a) for a in imagenes])
    return tema, avisos


def aviso(texto):
    print(('::warning::' if os.environ.get('GITHUB_ACTIONS') else '') + texto)


def actualizar(silencio=False):
    temas, usados = [], set()
    for carpeta in sorted((c for c in CANCIONES.iterdir() if c.is_dir() and c.name[0] not in '._'), key=natural):
        try:
            tema, avisos = leer_tema(carpeta)
            if tema['id'] in usados:
                raise ValueError('otra carpeta tiene un nombre equivalente')
        except ValueError as e:
            if not silencio:
                aviso(f'✗ {carpeta.name}: {e}. No aparecerá en el juego.')
            continue
        usados.add(tema['id'])
        temas.append(tema)
        if not silencio:
            n = len(tema['imagenes'])
            print(f'✓ {carpeta.name}: ' + (f'{n} {"imágenes" if n != 1 else "imagen"}' if n else 'sin imágenes (se usa el logo)'))
            for a in avisos:
                aviso(f'  {carpeta.name}: {a}')
    # De más antiguo a más reciente; "orden" manda si se indica
    temas.sort(key=lambda t: (t.get('orden', float('inf')), antiguedad(CANCIONES / t['carpeta'], t.get('fecha'))))
    (CANCIONES / 'songs.json').write_text(json.dumps(temas, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    if not silencio:
        print(f'{len(temas)} tema{"s" if len(temas) != 1 else ""} en el repertorio.')
    return len(temas)


class Servidor(SimpleHTTPRequestHandler):
    def do_GET(self):
        if self.path.split('?')[0].endswith('/songs/songs.json'):
            actualizar(silencio=True)
        super().do_GET()

    def end_headers(self):
        self.send_header('Cache-Control', 'no-cache')
        super().end_headers()

    def log_message(self, *args):
        pass


if __name__ == '__main__':
    if not actualizar() and '--jugar' not in sys.argv:
        sys.exit('No hay ningún tema completo en songs/.')
    if '--jugar' in sys.argv:
        puerto = next((int(a) for a in sys.argv[1:] if a.isdigit()), 8080)
        print(f'Juego en http://localhost:{puerto} (Ctrl+C para cerrar)')
        try:
            ThreadingHTTPServer(('127.0.0.1', puerto), partial(Servidor, directory=str(RAIZ))).serve_forever()
        except KeyboardInterrupt:
            pass
