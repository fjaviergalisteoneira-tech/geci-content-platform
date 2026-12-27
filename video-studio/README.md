# Estudio de vídeo

App local para convertir una foto en un vídeo corto con plantillas, al estilo de Pollo AI.
La app, las fotos y los vídeos están en tu ordenador; la generación puede hacerse por API
(fal.ai, de pago) o en tu propia tarjeta gráfica (ComfyUI).

## Empezar

1. Instala [Node.js](https://nodejs.org) 20 o superior.
2. Abre `iniciar.bat` (Windows) o `./iniciar.sh` (Mac y Linux). Se abre `http://127.0.0.1:4400`.
3. En **Ajustes**, mira «Tu equipo»: dice si tu gráfica sirve para generar en local.

### Con la API

Crea una clave en [fal.ai/dashboard/keys](https://fal.ai/dashboard/keys), carga saldo y pégala en Ajustes.
Con este motor la foto se envía a fal.ai (se pide que caduque en un día) y el vídeo se descarga a tu equipo.

| Modelo | Para | 5 s a 720p (27/12/2026) |
| --- | --- | --- |
| Seedance 1 Pro Fast | Plantillas de movimiento | 0,11 $ |
| Kling 2.6 Pro, sin audio | Plantillas de movimiento | 0,35 $ |
| PixVerse 5.5 Effects | Efectos «Solo con API» | 0,27 $ |

### En tu ordenador

Necesita una gráfica con unos 8 GB de VRAM como mínimo y unos 17 GB de disco.

1. Instala y abre [ComfyUI](https://www.comfy.org/download).
2. Carga la plantilla «Wan 2.2 5B Video Generation»: ofrece descargar los tres archivos del modelo.
3. Elige **Mi ordenador** en la app. Si ComfyUI usa otro puerto, cámbialo en Ajustes.

## Datos y seguridad

- Todo se guarda en `data/`, excluida de git. La clave se guarda ahí **sin cifrar**; si lo prefieres,
  define la variable de entorno `FAL_KEY`.
- El servidor solo escucha en `127.0.0.1` y rechaza peticiones de otras webs.
- Un envío de pago no se repite nunca de forma automática.

## Desarrollo

Sin dependencias. `npm test` ejecuta las pruebas con un fal.ai simulado. Las plantillas están en
`src/templates.mjs` y los modelos en `src/engines/`.

## Versión web para el móvil

`web/` y `api/` son la versión para iPhone, desplegada en Vercel (proyecto `geci-video-studio`, con
`video-studio/` como raíz). Usa solo la API de fal.ai. Necesita dos variables de entorno:

- `FAL_KEY`: la clave de fal.ai. No sale del servidor.
- `APP_PASSWORD`: contraseña de acceso, de 12 caracteres como mínimo. Cambiarla cierra todas las sesiones.

La lista de vídeos se guarda en el navegador y fal.ai borra cada vídeo a los 30 días.
