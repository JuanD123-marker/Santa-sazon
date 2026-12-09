/* =====================================================================
   SANTA SAZÓN · DATOS DEL MENÚ
   ---------------------------------------------------------------------
   Este es el ÚNICO archivo que necesitas editar para cambiar el menú.

   - precio: número sin puntos (36000 se muestra como $36.000).
             Usa null si el plato aún no tiene precio.
   - foto:   nombre del archivo dentro de img/platos/.
             Si la foto no existe, la tarjeta muestra "Foto próximamente".
   - fotos:  (opcional) fotos EXTRA del plato, se deslizan en el detalle.
             Ej: fotos: ["festin-paisa-2.jpg", "festin-paisa-3.jpg"]
   - destacado: true → tarjeta grande (solo para especialidades).
   - etiqueta: texto pequeño sobre la foto (ej. "Plato estrella").
   - Para quitar un plato, borra su bloque { ... } completo.
   - precioTexto: texto a mostrar cuando no hay precio (ej. "Consultar precio").
   - opciones: lo que el cliente elige al pedir. Ejemplos:
       Elegir una, sin cambiar precio:
         opciones: [{ nombre: "Pasta", valores: ["Larga", "Corta"] }]
       Elegir una que CAMBIA el precio del plato (precio final):
         opciones: [{ nombre: "Tipo", valores: [{ nombre: "Con jamón", precio: 13000 },
                                                { nombre: "Solos", precio: 11000 }] }]
       Adiciones (puede marcar varias o ninguna; "extra" se SUMA):
         opciones: [{ nombre: "Adiciones", multiple: true,
                      valores: [{ nombre: "Calentado", extra: 4000 }] }]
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
      direccion: "Cra. 52D, Cl. 75 AA Sur #280 · Mall Suramérica, primer piso",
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
  instagram: "restaurantesantasazon",

  /* Domicilios: una entrada por sede (mismo orden que "sedes") */
  domicilios: [
    { sede: "Abejorral", zonas: "Todo el pueblo", costo: "$4.000 · gratis si es cerca" },
    { sede: "Itagüí · Suramérica", zonas: "Itagüí, Sabaneta y Envigado. Otras zonas según disponibilidad", costo: "Desde $5.000 según la distancia" }
  ],
  mediosPago: "Aceptamos todos los medios de pago.",

  /* Eventos */
  eventos: {
    texto: "Celebra con nosotros cumpleaños, reuniones familiares, eventos empresariales, bodas y más. Atendemos en el restaurante o llevamos el servicio a tu lugar.",
    datos: [
      ["Hasta 150", "personas en el restaurante"],
      ["¿Evento grande?", "Llevamos el servicio a donde lo necesites. ¡Pregúntanos!"],
      ["A tu medida", "menú y montaje personalizados"]
    ],
    mensaje: "Hola Santa Sazón, quiero cotizar un evento 🎉\nTipo de evento: \nFecha: \nNúmero de personas: \nLugar (restaurante o externo): "
  }
};

/* Hoteles aliados (convenio). Si la lista queda vacía, la sección no aparece.
   - fotos:     todas las fotos que quieras, en img/hoteles/ (o direcciones web https://...). En la página se ve solo
                la PRIMERA (pon la mejor); al tocarla se abren todas en la galería.
   - servicios: lista corta (Wifi, Parqueadero, Desayuno incluido…).
   - whatsapp:  número con 57 adelante, sin espacios (ej. "573001234567").
                Mientras no esté, el botón sale en gris.
   - mapa:      enlace de Google Maps del hotel. Si no está, "Cómo llegar" busca
                el nombre del hotel en Google Maps.
   - beneficio y web son opcionales: si no están, no se muestran.
   ⚠ Estos 3 son de EJEMPLO: reemplázalos por los hoteles reales. */
const HOTELES = [
  { nombre: "Hotel aliado 1 (ejemplo)", municipio: "Abejorral",
    descripcion: "Aquí va una descripción corta del hotel: qué lo hace especial, qué tan cerca está del restaurante y para quién es ideal.",
    servicios: ["Wifi", "Parqueadero", "Desayuno incluido"],
    beneficio: "Aquí va el beneficio del convenio para nuestros clientes",
    /* Fotos de ejemplo (Unsplash, licencia gratuita): reemplazar por las del hotel */
    fotos: [
      "https://images.unsplash.com/photo-1582719478250-c89cae4dc85b?w=1400&q=75&auto=format&fit=crop",
      "https://images.unsplash.com/photo-1549638441-b787d2e11f14?w=1400&q=75&auto=format&fit=crop",
      "https://images.unsplash.com/photo-1631049552057-403cdb8f0658?w=1400&q=75&auto=format&fit=crop",
      "https://images.unsplash.com/photo-1578683010236-d716f9a3f461?w=1400&q=75&auto=format&fit=crop",
      "https://images.unsplash.com/photo-1737517302831-e7b8a8eaa97c?w=1400&q=75&auto=format&fit=crop"
    ] },
  { nombre: "Hotel aliado 2 (ejemplo)", municipio: "Abejorral",
    descripcion: "Aquí va una descripción corta del hotel: qué lo hace especial, qué tan cerca está del restaurante y para quién es ideal.",
    servicios: ["Wifi", "Habitaciones familiares", "Vista al pueblo"],
    beneficio: "Aquí va el beneficio del convenio para nuestros clientes",
    fotos: [] },
  { nombre: "Hotel aliado 3 (ejemplo)", municipio: "Itagüí",
    descripcion: "Aquí va una descripción corta del hotel: qué lo hace especial, qué tan cerca está del restaurante y para quién es ideal.",
    servicios: ["Wifi", "Parqueadero", "Cerca al Mall Suramérica"],
    beneficio: "Aquí va el beneficio del convenio para nuestros clientes",
    fotos: [] }
];

/* Bebidas: cada grupo tiene un precio; un ítem puede tener su propio "precio" */
const BEBIDAS = [
  { titulo: "Jugos naturales", precio: 8000, prefijo: "Jugo de",
    items: ["Fresa", "Mora", "Guanábana", "Lulo", "Mango"] },
  { titulo: "Jugos especiales", precio: 10000, prefijo: "Jugo de",
    items: ["Coco", "Maracuyá - fresa", "Mandarina - mango", "Sandía - maracuyá - mandarina", "Limonada de cereza", "Limonada de coco"] },
  { titulo: "Sodas", precio: 9000,
    items: ["Soda fresa - mandarina y stevia", "Soda saborizada de frutos rojos", "Soda saborizada de frutos amarillos"] },
  { titulo: "Sangría", precio: 13000,
    items: ["Sangría Santa Sazón tinto", "Sangría Pasión rosada"] },
  { titulo: "Vinos", precio: 12000,
    items: ["Vino Cabernet Sauvignon tinto", "Vino Embajador dulce y frío", "Vino rosé", "Vino caliente"] },
  { titulo: "Licores", precio: 12000,
    items: ["Baileys", "Nebuloso de tequila", "Cerveza"] }
];

/* Adiciones disponibles para los desayunos */
const ADICIONES_DESAYUNO = [{ nombre: "Adiciones", multiple: true, valores: [
  { nombre: "Calentado", extra: 4000 }
] }];

/* Adición de huevos para los desayunos paisas ("extra" se suma al precio del desayuno) */
const HUEVOS_DESAYUNO = { nombre: "Adición de huevos", valores: [
  { nombre: "Sin huevos", ninguno: true },
  { nombre: "Solos", extra: 2000 },
  { nombre: "Con jamón", extra: 2000 },
  { nombre: "Con aliños", extra: 3000 },
  { nombre: "Con maicitos", extra: 4000 },
  { nombre: "Con salchicha", extra: 4000 },
  { nombre: "Con tocineta", extra: 4000 },
  { nombre: "En cacerola", extra: 4000 }
] };
const DESAYUNO_PAISA = [HUEVOS_DESAYUNO, ...ADICIONES_DESAYUNO];
const PAPA = [{ nombre: "Papa", valores: ["Al vapor", "A la francesa"] }];
const PASTA = [{ nombre: "Pasta", valores: ["Larga", "Corta"] }];

const MENU = [
  {
    id: "especialidades", menu: "Especialidades",
    antetitulo: "Lo mejor de la casa", titulo: "Especialidades de la casa",
    grupos: [{
      platos: [
        { nombre: "Festín Paisa", precio: 29000, foto: "festin-paisa.jpg", destacado: true, etiqueta: "Especialidad",
          descripcion: "Fríjoles, arroz, ensalada, arepa, huevo frito, chicharrón, chorizo, tajada de maduro, aguacate y la carne que elijas (cañón, pechuga, res o carne molida). La abundancia de nuestra tierra en un solo plato. ¿Te atreves a terminarlo?",
          opciones: [{ nombre: "Carne", valores: ["Cañón de cerdo", "Pechuga", "Res", "Carne molida"] }] },
        { nombre: "Típico Caribeño", precio: 25000, foto: "tipico-caribeno.jpg", destacado: true, etiqueta: "Nuevo",
          descripcion: "Consomé de pescado, tilapia frita, arroz con coco, patacón, ensalada, bebida y postre. El sabor de la costa servido completo, de la entrada al dulce." }
      ]
    }]
  },
  {
    id: "fin-de-semana", menu: "Fin de semana",
    antetitulo: "Solo sábados y domingos", titulo: "Sopas de fin de semana",
    grupos: [{
      platos: [
        { nombre: "Mondongo", precio: 25000, foto: "mondongo.jpg",
          descripcion: "El mondongo paisa de toda la vida, espeso y bien sazonado, como el de los domingos en casa." },
        { nombre: "Sancocho de Morrillo y Espinazo", precio: 26000, foto: "sancocho.jpg",
          descripcion: "Sancocho de morrillo y espinazo cocinado sin afán, con todo el sabor del fogón." }
      ]
    }]
  },
  {
    id: "desayunos", menu: "Desayunos",
    antetitulo: "Para empezar el día", titulo: "Desayunos",
    grupos: [
      {
        subtitulo: "Desayunos paisas",
        nota: "Todos acompañados de arepa, mantequilla, cuajada y bebida. Agrégale huevos al gusto y calentado.",
        platos: [
          { nombre: "Desayuno con Chicharrón", precio: 16000, foto: "desayuno-chicharron.jpg", opciones: DESAYUNO_PAISA,
            descripcion: "Chicharrón crocante y dorado, de los que suenan al morderlos. Arranca el día como se debe en Antioquia." },
          { nombre: "Desayuno con Chorizo", precio: 16000, foto: "desayuno-chorizo.jpg", opciones: DESAYUNO_PAISA,
            descripcion: "Chorizo jugoso y bien sazonado, recién salido de la plancha. El sabor de la finca en tu mesa." },
          { nombre: "Desayuno con Carne de Res", precio: 16000, foto: "desayuno-res.jpg", opciones: DESAYUNO_PAISA,
            descripcion: "Carne de res tierna y en su punto. Energía de verdad para toda la jornada." },
          { nombre: "Desayuno con Pechuga", precio: 15000, foto: "desayuno-pechuga.jpg", opciones: DESAYUNO_PAISA,
            descripcion: "Pechuga a la plancha, liviana y llena de sabor." },
          { nombre: "Desayuno con Cañón", precio: 15000, foto: "desayuno-cerdo.jpg", opciones: DESAYUNO_PAISA,
            descripcion: "Cañón de cerdo dorado por fuera y jugoso por dentro. El desayuno completo que te deja listo para todo." },
          { nombre: "Desayuno con Morcilla", precio: 15000, foto: "desayuno-morcilla.jpg", opciones: DESAYUNO_PAISA,
            descripcion: "Morcilla tradicional, frita o bañada en hogao casero. Puro sabor de pueblo." }
        ]
      },
      {
        subtitulo: "Huevos al gusto",
        nota: "Acompañados de arepa, mantequilla, cuajada y bebida.",
        platos: [
          { nombre: "Huevos al Gusto", precio: 14000, foto: "huevos-jamon.jpg", opciones: [
              { nombre: "Preparación", valores: [
                { nombre: "Con jamón", precio: 14000 },
                { nombre: "Con aliños", precio: 14000 },
                { nombre: "En cacerola", precio: 14000 },
                { nombre: "Con salchicha", precio: 15000 },
                { nombre: "Con tocineta", precio: 15000 }
              ] },
              ...ADICIONES_DESAYUNO
            ],
            descripcion: "Huevos frescos como más te gusten: con jamón, con aliños, en cacerola, con salchicha o con tocineta. Como en casa, pero sin lavar loza." },
          { nombre: "Omelette con Jamón y Mozzarella", precio: 16000, foto: "omelette.jpg", opciones: ADICIONES_DESAYUNO,
            descripcion: "Tortilla esponjosa rellena de mozzarella derretida y jamón. Cada bocado se estira." }
        ]
      }
    ]
  },
  {
    id: "entradas", menu: "Entradas",
    antetitulo: "Para compartir", titulo: "Entradas",
    grupos: [{
      platos: [
        { nombre: "Montaditos para 4", precio: 14000, foto: "montaditos.jpg",
          opciones: [{ nombre: "Base", valores: ["Arepitas", "Patacones"] }],
          descripcion: "4 arepitas o patacones con chicharrón crocante y guacamole fresco. El abrebocas perfecto para compartir… o no." },
        { nombre: "Deditos de Queso para 4", precio: 12000, foto: "deditos-queso.jpg",
          descripcion: "Crocantes por fuera, con queso derretido por dentro y un toque dulce de mermelada." },
        { nombre: "Queso Crema con Mermelada de Mora", precio: 12000, foto: "queso-mora.jpg", etiqueta: "Nuevo",
          descripcion: "Cremoso queso crema acompañado de mermelada artesanal de mora, con un toque dulce y frutal." },
        { nombre: "Queso Crema con Mermelada de Uchuva", precio: 12000, foto: "queso-uchuva.jpg", etiqueta: "Nuevo",
          descripcion: "Queso crema con mermelada de uchuva, en un equilibrio de notas dulces y cítricas." }
      ]
    }]
  },
  {
    id: "carnes", menu: "Carnes",
    antetitulo: "Proteína madurada y seleccionada", titulo: "Carnes a la plancha",
    nota: "Todas nuestras carnes vienen acompañadas de ensalada, arepa y papa al vapor o a la francesa.",
    grupos: [{
      platos: [
        { nombre: "Volcán de Solomito (230 g)", precio: 47000, foto: "volcan-solomito.jpg", etiqueta: "Plato estrella",
          descripcion: "230 g de solomito bañados en licor de café, con tocineta y champiñones, sobre una cama de puré de papa gratinado. Nuestro plato estrella." },
        { nombre: "Churrasco", precio: 40000, foto: "churrasco.jpg", opciones: PAPA,
          descripcion: "Corte jugoso y madurado, sellado a la perfección en la plancha. Para los verdaderos amantes de la carne." },
        { nombre: "Punta de Anca", precio: 40000, foto: "punta-anca.jpg", opciones: PAPA,
          descripcion: "Con su capita de grasa que se derrite y le da todo el sabor. Tierna, jugosa e irresistible." },
        { nombre: "Costilla en Salsa BBQ de Bocadillo", precio: 38000, foto: "costillas-bbq.jpg", opciones: PAPA,
          descripcion: "Costillas que se desprenden del hueso, glaseadas en nuestra salsa BBQ de bocadillo. Prepárate para chuparte los dedos." },
        { nombre: "Pechuga a la Plancha", precio: 35000, foto: "pechuga-plancha.jpg", opciones: PAPA,
          descripcion: "Pechuga suave y bien sazonada, dorada al punto. Generosa, liviana y llena de sabor." },
        { nombre: "Pechuga Gratinada", precio: 40000, foto: "pechuga-gratinada.jpg", opciones: PAPA,
          descripcion: "Pechuga jugosa cubierta con una capa de queso gratinado que se derrite. Más rica imposible." },
        { nombre: "Cañón a la Plancha", precio: 35000, foto: "canon-cerdo.jpg", opciones: PAPA,
          descripcion: "El corte más fino del cerdo, tierno y dorado. Se deshace en la boca." },
        { nombre: "Lengua en Salsa Criolla (250 g)", precio: 34000, foto: "lengua-criolla.jpg",
          descripcion: "Lengua de res suavecita en salsa criolla casera, acompañada de ensalada, arepa y papa al vapor. Una receta tradicional que enamora." }
      ]
    }]
  },
  {
    id: "pastas", menu: "Pastas",
    antetitulo: "Elige pasta corta o larga", titulo: "Pastas artesanales",
    grupos: [{
      platos: [
        { nombre: "Carbonara Santa Sazón con Pechuga", precio: 26000, foto: "carbonara-pechuga.jpg", opciones: PASTA,
          descripcion: "Pasta en salsa blanca cremosa con pechuga, tocineta, champiñones, maicitos, parmesano y pan artesanal." },
        { nombre: "Carbonara Santa Sazón con Salmón", precio: 40000, foto: "carbonara-salmon.jpg", opciones: PASTA,
          descripcion: "Nuestra carbonara en versión gourmet: salsa blanca cremosa con salmón, tocineta, champiñones, maicitos, parmesano y pan artesanal." },
        { nombre: "Pasta Bolognesa", precio: 28000, foto: "bolognesa.jpg", opciones: PASTA,
          descripcion: "Carne fina de res molida en salsa napolitana, con parmesano y pan artesanal. El clásico italiano con sazón paisa." },
        { nombre: "Pasta con Camarones", precio: 40000, foto: "pasta-camarones.jpg", opciones: PASTA,
          descripcion: "200 g de camarones con vegetales en nuestra salsa rosada de la casa, con parmesano y pan artesanal." }
      ]
    }]
  },
  {
    id: "pescados", menu: "Pescados",
    antetitulo: "Frescura en cada bocado", titulo: "Pescados",
    grupos: [{
      platos: [
        { nombre: "Salmón a la Plancha", precio: 50000, foto: "salmon.jpg",
          descripcion: "Salmón a la plancha bañado en reducción de balsámico y miel, acompañado de puré de papa." },
        { nombre: "Trucha en Salsa Marinera y Camarones", precio: 43000, foto: "trucha-camarones.jpg",
          opciones: [{ nombre: "Acompañamiento", valores: [
            { nombre: "Sin papas", precio: 43000 },
            { nombre: "Con papa a la francesa", precio: 45000 }
          ] }],
          descripcion: "380 g de trucha bañada en 200 g de camarón en salsa marinera. Un plato abundante que conquista al primer bocado." },
        { nombre: "Trucha al Ajillo", precio: 30000, foto: "trucha-ajillo.jpg",
          opciones: [{ nombre: "Acompañamiento", valores: [
            { nombre: "Sin papas", precio: 30000 },
            { nombre: "Con papa a la francesa", precio: 32000 }
          ] }],
          descripcion: "380 g de trucha fresca con salsa de ajo dorado. Sencilla, aromática y deliciosa." },
        { nombre: "Consomé de Bagre Santa Sazón", precio: 15000, foto: "consome-bagre.jpg",
          descripcion: "Consomé de bagre con leche de coco, receta de la casa. Calientico, cremoso y reconfortante." }
      ]
    }]
  },
  {
    id: "tardear", menu: "Para tardear",
    antetitulo: "Antojos de la tarde", titulo: "Para tardear",
    grupos: [{
      platos: [
        { nombre: "Sándwich de Pechuga Apanada", precio: 23000, foto: "sandwich.jpg",
          descripcion: "Pan artesanal con pechuga apanada, jamón, mozzarella derretida y salsa de la casa, con papas." },
        { nombre: "Burrito de Res Desmechada", precio: 23000, foto: "burrito.jpg",
          descripcion: "Burrito con carne de res desmechada jugosa, acompañado de papas a la francesa." },
        { nombre: "Chuzo de Pollo", precio: 23000, foto: "chuzo-pollo.jpg",
          descripcion: "Chuzo de pollo dorado a la parrilla, con arepa y papas." },
        { nombre: "Mini Arepitas Rellenas", precio: 16000, foto: "mini-arepitas.jpg", etiqueta: "Nuevo",
          descripcion: "Arepitas pequeñas, doraditas y bien rellenas. Para picar sin culpa." },
        { nombre: "Montaditos de Chicharrón o Chorizo", precio: 14000, foto: "montaditos-tardear.jpg", etiqueta: "Nuevo",
          opciones: [{ nombre: "Proteína", valores: ["Chicharrón", "Chorizo"] }],
          descripcion: "Montaditos con chicharrón crocante o chorizo, ideales para acompañar la tarde." }
      ]
    }]
  },
  {
    id: "infantil", menu: "Infantil",
    antetitulo: "Para los más chicos", titulo: "Menú infantil",
    grupos: [{
      platos: [
        { nombre: "Cajita de Juli", precio: 20000, foto: "cajita-chiquis.jpg",
          descripcion: "Deditos de pechuga apanada con papitas fritas. Para que los más pequeños también disfruten." },
        { nombre: "Pasta Mati", precio: 18000, foto: "pasta-mati.jpg", etiqueta: "Nuevo",
          descripcion: "Porción de spaghetti con tocineta, parmesano y salsa blanca." },
        { nombre: "Pasta Santico", precio: 20000, foto: "pasta-santico.jpg", etiqueta: "Nuevo",
          descripcion: "Pasta con deditos de pollo apanados y salsa blanca." }
      ]
    }]
  }
];
