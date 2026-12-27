// Dos tipos de plantilla:
//  - kind "effect": efecto entrenado de PixVerse 5.5. Solo por API. `effect` debe
//    coincidir literalmente con el enum de fal-ai/pixverse/v5.5/effects.
//  - kind "prompt": instrucción de movimiento. Sirve para la API y para el motor local.
// Las instrucciones van en inglés porque es el idioma habitual de estos modelos.

const effect = (id, category, name, description, value) =>
  ({ id, kind: 'effect', category, name, description, effect: value });
const prompt = (id, category, name, description, text) =>
  ({ id, kind: 'prompt', category, name, description, prompt: text });

const KEEP = 'Keep the subject, its shape, colors, logos and text exactly as in the image.';

export const TEMPLATES = [
  prompt('giro-producto', 'Producto', 'Giro de estudio', 'La cámara rodea el producto con luz de estudio.',
    `Smooth slow orbit of the camera around the product, soft studio lighting, subtle reflections moving across the surface. ${KEEP}`),
  prompt('acercamiento', 'Producto', 'Acercamiento premium', 'Avance lento de cámara hasta el detalle.',
    `Slow cinematic push-in toward the product, shallow depth of field, gentle light sweep, premium commercial look. ${KEEP}`),
  prompt('salpicadura', 'Producto', 'Salpicadura de agua', 'Agua a cámara lenta alrededor del producto.',
    `Crystal clear water splashes around the product in slow motion, droplets catching the light, high-end advertising shot. ${KEEP}`),
  prompt('humo-luz', 'Producto', 'Humo y luces', 'Niebla baja y haces de luz de presentación.',
    `Low mist drifts around the product while light beams slowly sweep the scene, dramatic product reveal, static camera. ${KEEP}`),

  effect('producto-gigante', 'Anuncio', 'Producto gigante', 'El producto aparece a escala enorme.', 'Giant Product'),
  effect('valla', 'Anuncio', 'Valla publicitaria', 'El producto protagoniza una valla.', 'Billboard AD'),
  effect('valla-3d', 'Anuncio', 'Pantalla 3D', 'Anuncio que parece salir de la pantalla.', '3D Naked-Eye AD'),
  effect('explosion-caja', 'Anuncio', 'Explosión del paquete', 'El paquete se abre de golpe.', 'Package Explosion'),
  effect('primer-plano', 'Anuncio', 'Primer plano', 'Plano detalle del producto.', 'Product close-up'),
  effect('playa', 'Anuncio', 'Anuncio en la playa', 'Ambientación de playa.', 'Beach AD'),
  effect('supermercado', 'Anuncio', 'Supermercado', 'Ambientación de supermercado.', 'Supermarket AD'),
  effect('camion', 'Anuncio', 'Camión publicitario', 'El producto anunciado en un camión.', 'Truck AD'),
  effect('grafiti', 'Anuncio', 'Grafiti', 'Anuncio con estética de arte urbano.', 'Graffiti AD'),
  effect('paracaidas', 'Anuncio', 'Entrega en paracaídas', 'El producto llega desde el aire.', 'Parachute Delivery'),
  effect('montaje', 'Anuncio', 'Montaje mecánico', 'El producto se ensambla pieza a pieza.', 'Mechanical Assembly'),

  prompt('foto-viva', 'Escena', 'Foto viva', 'Movimiento natural y sutil de la escena.',
    `Bring the photo to life with subtle natural motion: gentle breeze, soft light changes, small realistic movements. Static camera. ${KEEP}`),
  prompt('dron', 'Escena', 'Vuelo de dron', 'La cámara se eleva y descubre el entorno.',
    `Aerial drone move: the camera rises smoothly and pulls back, revealing the surroundings, realistic parallax. ${KEEP}`),
  prompt('nieve', 'Escena', 'Nevada', 'Empieza a nevar suavemente.',
    `Soft snow begins to fall over the scene, large flakes drifting past the camera, calm wintery atmosphere, static camera. ${KEEP}`),
  prompt('atardecer', 'Escena', 'Atardecer acelerado', 'La luz pasa del día al atardecer.',
    `Time-lapse: the light changes smoothly from daytime to golden sunset, shadows move, clouds drift. Static camera. ${KEEP}`),

  effect('figura-3d', 'Divertido', 'Fábrica de figuras', 'Se convierte en una figura coleccionable.', '3D Figurine Factory'),
  effect('nubes', 'Divertido', 'Nube de ensueño', 'Transformación con nubes.', 'Dreamlike Cloud'),
  effect('metal-liquido', 'Divertido', 'Metal líquido', 'Transformación en metal líquido.', 'Liquid Metal'),
  effect('zoom-tierra', 'Divertido', 'Zoom desde la Tierra', 'Zoom entre el planeta y la imagen.', 'Earth Zoom'),
  effect('bola-nieve', 'Divertido', 'Bola de nieve', 'La imagen dentro de una bola de nieve.', 'Snow Globe Maker'),
  effect('pixel', 'Divertido', 'Mundo píxel', 'Transformación a estilo pixelado.', 'Pixel World'),
];

export const getTemplate = (id) => TEMPLATES.find((t) => t.id === id);

// Lista pública: el navegador no necesita la instrucción completa.
export const publicTemplates = () =>
  TEMPLATES.map(({ id, kind, category, name, description }) => ({ id, kind, category, name, description }));

export function buildPrompt(template, detail = '') {
  const extra = detail.trim();
  return extra ? `${template.prompt} Additional direction: ${extra}` : template.prompt;
}
