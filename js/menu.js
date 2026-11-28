/* =====================================================================
   SANTA SAZÓN · DATOS DEL MENÚ
   ---------------------------------------------------------------------
   Este es el ÚNICO archivo que necesitas editar para cambiar el menú.

   - precio: número sin puntos (36000 se muestra como $36.000).
             Usa null si el plato aún no tiene precio.
   - foto:   nombre del archivo dentro de img/platos/.
             Si la foto no existe, la tarjeta muestra "Foto próximamente".
   - destacado: true → tarjeta grande (solo para especialidades).
   - etiqueta: texto pequeño sobre la foto (ej. "Plato estrella").
   - Para quitar un plato, borra su bloque { ... } completo.
   ===================================================================== */

const NEGOCIO = {
  nombre: "Santa Sazón",
  mensajePedido: "Hola Santa Sazón, quiero hacer un pedido 😋",
  sedes: [
    {
      nombre: "Abejorral",
      direccion: "Cra. 51 #50-27",
      telefono: "+57 321 751 1221",
      whatsapp: "573217511221",
      mapa: "https://www.google.com/maps/search/?api=1&query=Cra+51+%2350-27+Abejorral+Antioquia"
    },
    {
      nombre: "Itagüí · Suramérica",
      direccion: "Mall Suramérica",
      telefono: "+57 323 561 1673",
      whatsapp: "573235611673",
      mapa: "https://www.google.com/maps/search/?api=1&query=Mall+Suram%C3%A9rica+Itag%C3%BC%C3%AD"
    }
  ],
  horario: [
    ["Lunes a jueves", "9:00 a.m. – 4:30 p.m."],
    ["Viernes", "8:00 a.m. – 4:30 p.m."],
    ["Sábados, domingos y festivos", "8:00 a.m. – 6:00 p.m."]
  ],
  instagram: "restaurantesantasazon"
};

const JUGOS = {
  precioAgua: 5000,
  precioLeche: 7000,
  sabores: [
    "Coco maracuyá", "Fresa mandarina", "Fresa sandía", "Mango maracuyá",
    "Fresa", "Guanábana", "Mandarina", "Mango", "Maracuyá", "Mora", "Lulo",
    "Limonada de coco", "Limonada de hierbabuena"
  ]
};

const MENU = [
  {
    id: "especialidades", menu: "Especialidades",
    antetitulo: "Lo mejor de la casa", titulo: "Especialidades de la casa",
    grupos: [{
      platos: [
        { nombre: "Festín Paisa", precio: 27000, foto: "festin-paisa.jpg", destacado: true, etiqueta: "Especialidad",
          descripcion: "Fríjoles, arroz, ensalada, arepa, huevo frito, chicharrón, tajada de maduro, aguacate y la carne que elijas (cañón, pechuga, res o carne molida). La abundancia de nuestra tierra en un solo plato. ¿Te atreves a terminarlo?" },
        { nombre: "Típico Caribeño", precio: null, foto: "tipico-caribeno.jpg", destacado: true, etiqueta: "Próximamente",
          descripcion: "Muy pronto en nuestra carta." }
      ]
    }]
  },
  {
    id: "desayunos", menu: "Desayunos",
    antetitulo: "Para empezar el día", titulo: "Desayunos",
    grupos: [
      {
        subtitulo: "Desayunos paisas",
        nota: "Todos se pueden acompañar con adición de huevos al gusto (solos, con aliños, jamón, maicitos, salchicha o tocineta) y calentado.",
        platos: [
          { nombre: "Desayuno con Chicharrón", precio: 15000, foto: "desayuno-chicharron.jpg",
            descripcion: "Chicharrón crocante y dorado, de los que suenan al morderlos. Pídelo con adición de huevos al gusto (solos, con aliños, jamón, maicitos, salchicha o tocineta) y calentado, y arranca el día como se debe en Antioquia." },
          { nombre: "Desayuno con Chorizo", precio: 15000, foto: "desayuno-chorizo.jpg",
            descripcion: "Chorizo jugoso y bien sazonado, recién salido de la plancha. Acompáñalo con adición de huevos a tu gusto y calentado para tener el sabor de la finca en tu mesa." },
          { nombre: "Desayuno con Carne de Res", precio: 15000, foto: "desayuno-res.jpg",
            descripcion: "Carne de res tierna y en su punto. Agrégale adición de huevos al gusto y calentado y tendrás energía de verdad para toda la jornada." },
          { nombre: "Desayuno con Carne de Cerdo", precio: 15000, foto: "desayuno-cerdo.jpg",
            descripcion: "Cerdo dorado por fuera y jugoso por dentro. Con adición de huevos y calentado es el desayuno completo que te deja listo para todo." },
          { nombre: "Desayuno con Pechuga", precio: 14000, foto: "desayuno-pechuga.jpg",
            descripcion: "Pechuga a la plancha, liviana y llena de sabor. Puedes sumarle adición de huevos al gusto y calentado." },
          { nombre: "Desayuno con Morcilla", precio: 14000, foto: "desayuno-morcilla.jpg",
            descripcion: "Morcilla tradicional, frita o bañada en hogao casero. Con adición de huevos y calentado es puro sabor de pueblo." }
        ]
      },
      {
        subtitulo: "Huevos al gusto",
        platos: [
          { nombre: "Huevos con Jamón", precio: 13000, foto: "huevos-jamon.jpg",
            descripcion: "Huevos frescos con jamón, sencillos y deliciosos, como en casa pero sin lavar loza." },
          { nombre: "Huevos con Aliños", precio: 13000, foto: "huevos-alinos.jpg",
            descripcion: "Revueltos con tomate y cebolla al estilo de la abuela. El clásico que nunca falla." },
          { nombre: "Huevos con Salchicha", precio: 13000, foto: "huevos-salchicha.jpg",
            descripcion: "Huevos con salchicha dorada. El favorito de grandes y chiquitos." },
          { nombre: "Huevos con Tocineta", precio: 13000, foto: "huevos-tocineta.jpg",
            descripcion: "Tocineta crocante sobre huevos recién hechos. La combinación perfecta de la mañana." },
          { nombre: "Huevos en Cacerola", precio: 12000, foto: "huevos-cacerola.jpg",
            descripcion: "Huevos cocinados lentamente en cacerola, cremosos y calienticos. Un mimo para empezar el día." },
          { nombre: "Huevos Solos", precio: 11000, foto: "huevos-solos.jpg",
            descripcion: "Huevos frescos preparados a tu gusto: fritos, revueltos o pericos." },
          { nombre: "Omelette Santa Sazón", precio: 13000, foto: "omelette.jpg",
            descripcion: "Tortilla esponjosa rellena de mozzarella derretida y jamón premium de cerdo. Cada bocado se estira." },
          { nombre: "Calentado (adicional)", precio: 3000, foto: "calentado.jpg",
            descripcion: "Agrégale a tu desayuno nuestro calentado paisa de fríjoles y arroz. ¡Así sí es desayuno antioqueño!" }
        ]
      }
    ]
  },
  {
    id: "entradas", menu: "Entradas",
    antetitulo: "Para compartir", titulo: "Entradas",
    grupos: [{
      platos: [
        { nombre: "Deditos de Queso con Mermelada", precio: 12000, foto: "deditos-queso.jpg",
          descripcion: "Crocantes por fuera, con queso derretido por dentro y un toque dulce de mermelada. Pruébalos y verás que uno no alcanza." },
        { nombre: "Montaditos", precio: 12000, foto: "montaditos.jpg",
          descripcion: "4 arepitas o patacones con chicharrón crocante y guacamole fresco. El abrebocas perfecto para compartir… o no." }
      ]
    }]
  },
  {
    id: "carnes", menu: "Carnes",
    antetitulo: "Proteína madurada y seleccionada", titulo: "Carnes a la plancha",
    nota: "Todas incluyen ensalada, arepa y papa al vapor o a la francesa.",
    grupos: [{
      platos: [
        { nombre: "Volcán de Solomito (250 g)", precio: 47000, foto: "volcan-solomito.jpg", etiqueta: "Plato estrella",
          descripcion: "Medallones de solomito bañados en licor de café, con tocineta y champiñones, sobre una cama de puré de papa gratinado. Nuestro plato estrella: una explosión de sabor." },
        { nombre: "Churrasco (250 g)", precio: 36000, foto: "churrasco.jpg",
          descripcion: "Corte jugoso y madurado, sellado a la perfección en la plancha. Para los verdaderos amantes de la carne. Incluye ensalada, arepa y papa al vapor o a la francesa." },
        { nombre: "Punta de Anca (250 g)", precio: 36000, foto: "punta-anca.jpg",
          descripcion: "Con su capita de grasa que se derrite y le da todo el sabor. Tierna, jugosa e irresistible. Incluye ensalada, arepa y papa al vapor o a la francesa." },
        { nombre: "Costillas en Salsa BBQ (370 g)", precio: 37000, foto: "costillas-bbq.jpg",
          descripcion: "370 g de costillas que se desprenden del hueso, glaseadas en salsa BBQ. Prepárate para chuparte los dedos. Incluye ensalada, arepa y papa al vapor o a la francesa." },
        { nombre: "Filete de Pechuga a la Plancha (300 g)", precio: 32000, foto: "pechuga-plancha.jpg",
          descripcion: "300 g de pechuga suave y bien sazonada, dorada al punto. Generosa, liviana y llena de sabor. Incluye ensalada, arepa y papa al vapor o a la francesa." },
        { nombre: "Filete de Pechuga Gratinada (300 g)", precio: 35000, foto: "pechuga-gratinada.jpg",
          descripcion: "300 g de pechuga jugosa cubierta con una capa de queso gratinado que se derrite. Más rica imposible. Incluye ensalada, arepa y papa al vapor o a la francesa." },
        { nombre: "Cañón de Cerdo a la Plancha (300 g)", precio: 32000, foto: "canon-cerdo.jpg",
          descripcion: "300 g del corte más fino del cerdo, tierno y dorado. Se deshace en la boca. Incluye ensalada, arepa y papa al vapor o a la francesa." },
        { nombre: "Lengua en Salsa Criolla (250 g)", precio: 32000, foto: "lengua-criolla.jpg",
          descripcion: "Lengua de res suavecita, bañada en salsa criolla casera. Una receta tradicional que enamora. Incluye ensalada, arepa y papa al vapor o a la francesa." }
      ]
    }]
  },
  {
    id: "pastas", menu: "Pastas",
    antetitulo: "Pasta larga o corta", titulo: "Pastas",
    grupos: [{
      platos: [
        { nombre: "Carbonara Santa Sazón con Pechuga", precio: 25000, foto: "carbonara-pechuga.jpg",
          descripcion: "Pasta en salsa blanca cremosa con pechuga, tocineta, champiñones, maicitos, parmesano y pan artesanal. Una tentación en cada tenedor. Elige pasta larga o corta." },
        { nombre: "Carbonara Santa Sazón con Salmón", precio: 35000, foto: "carbonara-salmon.jpg",
          descripcion: "Nuestra carbonara de la casa en versión gourmet, con salmón, tocineta, champiñones, maicitos, parmesano y pan artesanal. Elige pasta larga o corta." },
        { nombre: "Pasta Bolognesa", precio: 25000, foto: "bolognesa.jpg",
          descripcion: "Carne fina de res molida en salsa napolitana, con parmesano y pan artesanal. El clásico italiano con sazón paisa. Elige pasta larga o corta." },
        { nombre: "Pasta con Camarones", precio: 38000, foto: "pasta-camarones.jpg",
          descripcion: "200 g de camarones con vegetales en nuestra salsa rosada de la casa, con parmesano y pan artesanal. Sabor a mar en cada bocado. Elige pasta larga o corta." }
      ]
    }]
  },
  {
    id: "pescados", menu: "Pescados",
    antetitulo: "Frescura en cada bocado", titulo: "Pescados",
    grupos: [{
      platos: [
        { nombre: "Trucha con Camarones en Salsa Marinera", precio: 43000, foto: "trucha-camarones.jpg",
          descripcion: "380 g de trucha bañada en 200 g de camarones en salsa marinera. Un plato abundante que conquista al primer bocado." },
        { nombre: "Trucha al Ajillo", precio: 30000, foto: "trucha-ajillo.jpg",
          descripcion: "380 g de trucha fresca con salsa de ajo dorado. Sencilla, aromática y deliciosa." },
        { nombre: "Salmón", precio: 45000, foto: "salmon.jpg",
          descripcion: "250 g de salmón jugoso y perfectamente cocido. La opción saludable que no sacrifica sabor." },
        { nombre: "Consomé de Bagre Santa Sazón", precio: 13000, foto: "consome-bagre.jpg",
          descripcion: "Consomé de bagre con leche de coco, receta de la casa. Calientico, cremoso y reconfortante." }
      ]
    }]
  },
  {
    id: "tardear", menu: "Para tardear",
    antetitulo: "Antojos de la tarde", titulo: "Para tardear",
    grupos: [{
      platos: [
        { nombre: "Sándwich Santa Sazón", precio: 22000, foto: "sandwich.jpg",
          descripcion: "Pan artesanal con res desmechada o filete de pechuga apanada, jamón, mozzarella derretida y salsa de la casa, con papas. Para antojarse en la tarde." },
        { nombre: "Burrito", precio: 20000, foto: "burrito.jpg",
          descripcion: "Burrito con carne desmechada jugosa, acompañado de papas a la francesa. Abundante, rico y para comer con las manos." },
        { nombre: "Chuzo de Pollo", precio: 20000, foto: "chuzo-pollo.jpg",
          descripcion: "Chuzo de pollo dorado a la parrilla, con arepa y papas. El antojo perfecto para la tarde." }
      ]
    }]
  },
  {
    id: "infantil", menu: "Infantil",
    antetitulo: "Para los más pequeños", titulo: "Menú infantil",
    grupos: [{
      platos: [
        { nombre: "Cajita Chiquis Santa Sazón", precio: 20000, foto: "cajita-chiquis.jpg",
          descripcion: "Deditos de pechuga apanada con papitas fritas, bebida y ¡una sorpresa! Para que los más pequeños también disfruten." }
      ]
    }]
  }
];
