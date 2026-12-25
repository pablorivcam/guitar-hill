# Guitar Hill

Juego de ritmo en 3D para navegador con la música de Cividade Hill.

## Jugar en tu ordenador

Necesitas Python 3. Desde la carpeta del proyecto:

```bash
python3 repertorio.py --jugar
```

Después entra en http://localhost:8080. No funciona abriendo `index.html` con doble clic.

## Publicarlo con GitHub Pages

Solo la primera vez: en GitHub, **Settings → Pages → Source → GitHub Actions**. Desde entonces, cada cambio en la rama `main` actualiza la web en un par de minutos (pestaña **Actions**).

Para añadir un tema desde la web de GitHub: entra en `songs/`, pulsa **Add file → Upload files**, arrastra la carpeta entera del tema y confirma con **Commit changes**. No hace falta ejecutar nada.

## Añadir, cambiar o quitar canciones

Cada subcarpeta de `songs/` es un tema:

```
songs/
  fillo-da-mina-nai/
    audio.mp3         obligatorio
    notas.mid         obligatorio
    cancion.json      opcional
    portada.png       opcional: portada, y primera del carrusel
    1.jpg  2.jpg ...  opcional: resto del carrusel, por orden de nombre
```

Los archivos pueden llamarse como quieras; se reconocen por su extensión. Las imágenes pueden ser JPG, PNG o WebP. La que se llame `portada` (`portada.png`, `.jpg` o `.webp`) es la portada del tema en el repertorio y la primera del carrusel; el resto sigue por orden de nombre. Sin `portada`, se usa la primera imagen; sin imágenes, el logo. La carátula del MP3 se ignora.

En GitHub la lista se actualiza sola. En tu ordenador, tras cambiar algo:

```bash
python3 repertorio.py
```

El script avisa si a una carpeta le falta algo. Con `--jugar` la lista se actualiza sola en cada recarga. Para esconder un tema sin borrarlo, pon `_` delante del nombre de su carpeta. `songs/songs.json` y los `.mid.json` los genera el script: no los edites.

### cancion.json

Todos los campos son opcionales:

```json
{
  "titulo": "Mi canción",
  "artista": "Cividade Hill",
  "fecha": "2024-05-31",
  "bpm": 140,
  "offset": 0.037
}
```

- `titulo` y `artista`: si faltan, se leen del MP3 y, si no, se usan el nombre de la carpeta y Cividade Hill.
- `fecha`: por ejemplo `"2024-05-31"`. El repertorio va de la canción más antigua a la más reciente; sin `fecha`, cuenta el día en que se añadió al repositorio.
- `orden`: posición fija en el repertorio (1, 2, 3…). Los temas con `orden` van delante de los demás.
- `bpm` y `offset`: tempo real y segundos hasta el primer compás. Si faltan los dos, el juego los calcula comparando el MIDI con el audio.
- `final`: segundo del audio en el que termina la partida, para que suene una coda sin notas. Si falta, acaba dos segundos después de la última nota.

Se toca la pista de guitarra del MIDI (o la que tenga más notas). Si se llama `PART GUITAR`, se leen sus notas como un chart de Guitar Hero ya hecho.

El nombre de la carpeta identifica los récords: si lo cambias, los jugadores pierden los de ese tema.

## Puntuaciones

Antes del inicio se pide permiso para usar cookies. Si se acepta, cada canción guarda sus récords en una cookie (`gh_r_<id>`) durante 13 meses. Si el navegador bloquea las cookies, se usa `localStorage`. Se puede cambiar en Opciones.

## Código

| Archivo | Qué hace |
|---|---|
| `repertorio.py` | Lee `songs/`, genera la lista y abre el juego en local |
| `js/midi.js` | Lee el MIDI, crea las cuatro dificultades y sincroniza con el audio |
| `js/engine.js` | Reglas: aciertos, púa, HOPO, sostenidos, Bueu Power, rock |
| `js/stage.js` | Escenario 3D (three.js) |
| `js/amps.js` | Marcador 3D: amplificadores con LED, vúmetro y válvulas |
| `js/audio.js` | Reproducción, reloj y efectos |
| `js/library.js` | Repertorio, imágenes y récords |
| `js/main.js` | Pantallas, teclado, mando y táctil |

Tipografías: Protest Revolution y Barlow Condensed (OFL). three.js (MIT).
