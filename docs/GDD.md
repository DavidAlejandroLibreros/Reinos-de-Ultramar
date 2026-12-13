# Documento de Diseño — *Reinos de Ultramar* (título provisional)

> Juego de estrategia por turnos de colonización, comercio y conquista sobre un archipiélago hexagonal procedural.
> De 3 a 6 jugadores (humanos o IA), web multijugador, 3D low-poly. Versión del documento: 0.1 (30/11/2026).

**Estado:** borrador para revisar. Todos los números de costos, vida y fuerza son **valores iniciales de balance** y se ajustarán con pruebas.

---

## 0. Propuestas de nombre

| Nombre | Idea |
|---|---|
| **Reinos de Ultramar** | Reinos que se expanden más allá del mar. Es el título provisional. |
| **Coronas del Archipiélago** | Destaca a los gobernantes y las islas. |
| **Hexarquía** | Juego de palabras: hex + "-arquía" (gobierno). Corto y fácil de registrar. |
| **Mares de Corona** | Tono náutico y épico. |
| **La Isla de los Seis Reyes** | Narrativo; encaja con 6 jugadores. |
| **Dominios de Bruma** | Hace referencia a la niebla de guerra y la exploración. |

**Distancia legal frente a Catán:** el juego no usa el nombre "Catán", ni sus ilustraciones, ni sus nombres de cartas ("Caballero", "Ladrón", "Gran Ruta Comercial", etc.), ni su tablero fijo. Las mecánicas genéricas (hexágonos, recursos por dado) no tienen protección por copyright, pero la presentación debe ser propia. Todos los nombres de este documento son originales.

---

## 1. Pilares de diseño

1. **Cada partida es distinta:** el mapa es procedural (isla central más islas satélite) y está cubierto por niebla de guerra.
2. **Economía primero, guerra después:** el combate existe para *despejar el camino*, no para convertir el juego en un juego bélico.
3. **Nadie queda eliminado temprano:** las mecánicas de *Último Bastión* y el *cooldown de saqueo* evitan que un jugador quede fuera del juego.
4. **Defender es una estrategia válida:** las guarniciones y las murallas reciben bonificaciones claras.
5. **Asimetría con sabor histórico:** 8 gobernantes con una pasiva y una habilidad única cada uno.

---

## 2. Configuración de sala (lobby)

El anfitrión crea una sala y comparte un **código o enlace**. No hace falta cuenta, solo un nombre.

| Opción | Valores | Defecto |
|---|---|---|
| Jugadores | 3 – 6 (los huecos se pueden llenar con IA) | 6 |
| Puntos para ganar | 15 – 25 | 15 |
| Temporizador de turno | sin límite, 60 s, 90 s, 120 s, 180 s | 120 s |
| Cartas de evento | activado / desactivado | desactivado |
| Invasiones (bárbaros por tierra y piratas por mar) | activado / desactivado | desactivado |
| Tamaño del mapa | normal / grande | según el número de jugadores |
| Semilla del mapa | aleatoria o manual | aleatoria |

- El **anfitrión** (dueño de la sala) se distingue con una **coronita** junto a su nombre, en el lobby y en la partida. Es quien elige las reglas de la sala.
- La sala tiene un **chat** al pie de la pantalla de inicio.
- **Mínimo de 3 jugadores** en la partida; las IA cuentan para ese mínimo.
- Cada jugador elige **color** (entre 10) y **gobernante** (entre 8) en el lobby. Ambos son únicos por partida.
- **Desconexión:** una IA toma el control del jugador hasta que vuelva y le devuelve el mando al inicio de su siguiente turno.
- **Temporizador:** cuando se acaba el tiempo, el turno termina solo (si quedaba una tirada pendiente, se tira automáticamente).

**Colores:** Carmesí, Azul Real, Verde Bosque, Oro, Púrpura, Naranja, Marfil, Obsidiana, Turquesa, Granate.

---

## 3. El mapa

### 3.1 Estructura
- Rejilla hexagonal (coordenadas axiales) con relieve **leve**: montañas y colinas un poco más altas y agua animada, sin alturas dramáticas.
- **Isla central grande** de 12 + 3×jugadores hexágonos (21 con 3 jugadores, 30 con 6), con forma irregular generada por ruido.
- **Una isla satélite por jugador** (de 3 a 6), alternando medianas (de 4 a 2+jugadores hexágonos) y pequeñas (de 2 a 3).
- **Tamaño mínimo de cualquier isla: 2 hexágonos.** Nunca hay islotes de 1 hexágono.
- **Escala automática:** el tamaño se ajusta para que haya **entre 9 y 11 hexágonos de tierra por jugador** con cualquier número de jugadores. Comprobado con 200 semillas: 10,8 con 3 jugadores, 9,8 con 4, 9,7 con 5 y 9,3 con 6.
- **Equilibrio de producción:** se prueban 16 repartos de terrenos y números y se elige el que deja la producción media de cada recurso más pareja, para que ningún recurso salga solo con 2 y 12.
- **Generación coherente:**
  - Las islas satélite quedan **pegadas a la central**: normalmente con 2 hexágonos de mar de separación y nunca más de 3. Eso equivale a 2 o 3 barcos para llegar. Si otra isla tapa el rumbo, se prueba otro ángulo antes que alejarla.
  - Entre dos islas satélite hay al menos 1 hexágono de mar.
  - Ningún 6 ni 8 queda adyacente a otro 6 u 8.
  - Cada isla satélite tiene al menos 2 tipos de recurso.
  - La esmeralda tiende a aparecer en las islas exteriores, para que valga la pena explorar.
  - La isla central tiene al menos un hexágono de cada recurso base.

### 3.2 Terrenos y recursos

Hay 6 recursos. La proporción sigue la lógica 4/4/4/3/3 de la base y la esmeralda pertenece al grupo escaso.

| Recurso | Terreno | Peso de aparición |
|---|---|---|
| 🌲 Madera | Bosque | 4 |
| 🐑 Lana | Pradera | 4 |
| 🌾 Trigo | Campos | 4 |
| 🧱 Arcilla | Colinas | 3 |
| ⛏️ Hierro | Montañas | 3 |
| 💎 Esmeralda | Minas de cristal | 3 (está sesgada a las islas exteriores) |
| — | Páramo (no produce) | 1 o 2 por mapa; el Forajido empieza aquí |

### 3.3 Niebla de guerra (individual)
- **Cada jugador tiene su propia niebla y su propia exploración.** Lo que descubre un jugador no lo ven los demás.
- Al empezar, todos ven solo la **isla central** y el mar que la rodea en un radio de 1.
- Las construcciones, unidades y barcos **propios** revelan los hexágonos en un radio de 1 (los galeones en un radio de 2).
- Las construcciones y unidades enemigas solo se ven si están en un hexágono que el jugador ya descubrió.
- El servidor solo envía a cada cliente la información de los hexágonos que ese jugador ha descubierto, para que no se pueda hacer trampa leyendo el tráfico de red.

### 3.4 Puertos
- Puertos genéricos 3:1 y puertos especializados 2:1 (uno por recurso, incluida la esmeralda) en las costas.

---

## 4. Flujo del turno

1. **Fase inicial (colocación):** cada jugador empieza con **2 poblados y 2 caminos**, que coloca en la isla central en orden serpiente (1→6 y luego 6→1). Recibe los recursos de los hexágonos que rodean su segundo poblado. Se aplica la regla de distancia: no puede haber dos poblados en vértices adyacentes.
2. **Turno normal:**
   1. **Tirada** de 2 dados → producción. Con un 7 se activa el Forajido (ver §8).
   2. **Comercio:** con los jugadores, la banca (4:1) y los puertos.
   3. **Acciones** en cualquier orden: construir, reclutar, mover unidades y barcos, atacar, comprar y jugar Edictos (varios por turno).
   4. **Fin de turno.**
3. *(Opcional)* Las cartas de evento se revelan al inicio de cada **ronda**.

---

## 5. Construcciones y costos

| Elemento | Costo | Notas |
|---|---|---|
| Camino | Madera + Arcilla | Se construye en aristas de tierra. |
| Poblado | Madera + Arcilla + Lana + Trigo | **5 de vida.** Produce ×1. Vale 1 PV. |
| Ciudad (mejora) | 2 Trigo + 3 Hierro | **10 de vida.** Produce ×2. Vale 2 PV. Es la única construcción que recluta unidades. |
| Muralla (mejora de ciudad) | 2 Arcilla + 1 Esmeralda | +4 de vida y +1 de defensa a la guarnición. Una por ciudad. |
| Barco de ruta | Madera + Lana | Funciona como un camino sobre aristas de mar. |
| Galeón de guerra | 2 Madera + Hierro + Esmeralda | Máximo 2 por jugador. Ver §7. |
| Edicto Real (carta) | Lana + Trigo + Esmeralda | Ver §9. |

**Límites por jugador:** 15 caminos, 15 barcos, 5 poblados, 4 ciudades y 2 galeones.

---

## 6. Ejército terrestre

### 6.1 Unidades

| Unidad | Costo | Fuerza | Movimiento | Gana a | Pierde contra |
|---|---|---|---|---|---|
| 🛡️ **Lanceros** | Trigo + Hierro + Lana | 2 | 2 | Caballería | Arqueros |
| 🏹 **Arqueros** | Madera + Trigo + Hierro | 2 | 2 | Lanceros | Caballería |
| 🐎 **Caballería** | Trigo + Hierro + Lana + Esmeralda | 3 | 4 | Arqueros | Lanceros |

- Solo se reclutan **en ciudades**. La unidad aparece en el vértice de esa ciudad y no puede moverse en el turno en que se recluta.
- **Límite de mando:** como máximo 2 unidades por ciudad más 1 por poblado. Esto evita los ejércitos infinitos y obliga a expandirse para guerrear.

### 6.2 Posiciones y movimiento
- Las unidades se colocan en **vértices** y **aristas** de tierra.
- 1 paso = de un vértice a una arista adyacente, o de una arista a un vértice adyacente.
- Pueden atravesar sus propios caminos y los neutrales. Para pasar por un camino enemigo hay que destruirlo primero o que esté libre de unidades enemigas (si hay una unidad enemiga en una posición, esta **bloquea** el paso).
- Las unidades **no** cruzan el mar (los barcos no transportan tropas).

### 6.3 Combate entre unidades
Lo inicia el atacante moviendo sus unidades a una posición adyacente a las unidades enemigas y declarando el ataque.

1. **Fuerza de cada bando** = suma de la fuerza de sus unidades.
2. **Ventaja de tipo (piedra-papel-tijera):** cada unidad suma **+2** si en el bando contrario hay al menos un tipo de unidad al que vence.
3. **Bonificaciones del defensor:**
   - **+1 por unidad** si defiende en un vértice con poblado o ciudad propia (guarnición).
   - **+1 adicional** si la ciudad tiene Muralla.
4. **Resultado:** gana la fuerza mayor y el perdedor pierde todas sus unidades en ese choque. Si la diferencia fue de 1, el ganador también pierde 1 unidad (la que elija).
5. **Empate:** cada bando tira 1 dado y se suma. Si vuelve a empatar, gana el defensor.

### 6.4 Ataque a construcciones
- Solo se puede atacar un poblado o ciudad **si no tiene unidades enemigas en su vértice**.
- **Daño por ataque** = suma de la fuerza de las unidades adyacentes que atacan (cada unidad ataca una vez por turno).
- **Regeneración:** una construcción que no recibe daño durante una ronda completa recupera +2 de vida.
- **Al llegar a 0 de vida:**
  - **Poblado →** queda destruido por completo y el vértice se libera.
  - **Ciudad →** baja a **poblado con la vida completa (5)** y el atacante **roba 1 recurso** al azar.
- **Caminos:** una unidad situada sobre una arista con un camino enemigo sin defensa puede **destruirlo** como acción (esto rompe la Ruta más larga).

### 6.5 Saqueo
En lugar de hacer daño, el atacante puede **saquear** una construcción adyacente sin defensa:
- Poblado: roba 1 recurso. Ciudad: roba 2 recursos.
- **Cooldown:** una construcción saqueada o degradada queda **protegida durante 2 rondas**. No puede volver a ser saqueada ni atacada, y en la interfaz lleva un escudo con un contador.

### 6.6 Último Bastión (anti-eliminación)
Cuando a un jugador le queda **una sola construcción**:
- Se convierte automáticamente en **ciudad con Muralla**, que pasa a tener 20 de vida.
- La guarnición recibe **+3 de defensa** y la construcción no puede ser saqueada.
- El dueño recibe **1 recurso a elección por turno** para poder recuperarse.
- El estado termina en cuanto el jugador vuelve a tener 2 construcciones.

### 6.7 Exilio (si cae el Último Bastión)
Nadie queda eliminado. Si el Último Bastión cae:
- El jugador **pierde todos sus recursos en mano** y **todas sus unidades, barcos y galeones**.
- **Conserva sus puntos de victoria**, sus Edictos sin jugar, sus Monumentos y su gobernante. El Decreto solo se conserva si aún no lo había usado.
- **Refunda el reino:** al inicio de su siguiente turno coloca **1 ciudad y 2 caminos gratis** en cualquier vértice libre del mapa que respete la regla de distancia. Puede ser cualquier isla, aunque esté bajo su niebla, y la zona alrededor de la nueva ciudad queda revelada para él.
- La ciudad refundada está **protegida durante 2 rondas** (no se puede atacar ni saquear) para que pueda volver a arrancar.
- Los títulos (Ruta más larga, Mayor Ejército, Mayor Flota, Guardián) se recalculan normalmente.
- **Victoria por supervivencia:** gracias al Exilio no existe. La partida siempre se gana por puntos.

---

## 7. Mar: barcos, galeones y exploración

### 7.1 Barcos de ruta
- Se construyen en aristas de mar conectadas a un poblado o ciudad costera propia, o a otro barco propio.
- **Cuentan para la Ruta Comercial más larga**, junto con los caminos.
- **Movibles:** una vez por turno se puede mover **un** barco que esté en el extremo abierto de una ruta (que no conecte dos construcciones) a otra arista válida.
- Con barcos se llega a islas satélite y se puede fundar poblados en ellas.

### 7.2 Galeón de guerra (combate naval muy limitado)
Hay un solo tipo. Fuerza 2, movimiento 3 por aristas de mar y un máximo de 2 por jugador.
- **Bloqueo:** ningún rival puede construir barcos en la arista que ocupa un galeón ni en las adyacentes.
- **Hundir barco de ruta:** puede destruir un barco enemigo **solo si está en el extremo abierto** de su ruta, así que no puede partir una red por la mitad.
- **Galeón contra galeón:** gana la fuerza mayor y el empate se resuelve con dados. El perdedor se hunde.
- No ataca tierra, no transporta tropas y no saquea.

### 7.3 Exploración
- Revelar un hexágono de **tierra** por primera vez da **1 recurso** de ese tipo al jugador que lo revela. El páramo no da nada. Como la niebla es individual, cada jugador cobra esta recompensa la primera vez que *él* descubre un hexágono.
- Fundar el **primer poblado** en una isla satélite nueva da **1 Esmeralda**.
- La exploración nunca da puntos de victoria.

---

## 8. El Forajido (sustituye al "ladrón")
- Con un **7**, quien tenga más de 7 cartas descarta la mitad.
- Quien tiró mueve al Forajido a un hexágono: ese hexágono no produce y el jugador roba 1 carta a un dueño adyacente.
- El Forajido no puede ir a hexágonos cubiertos por la niebla.

---

## 9. Edictos Reales (cartas de desarrollo)

| Carta | Cantidad | Efecto |
|---|---|---|
| **Capitán de la Guardia** | 16 | Mueve al Forajido y roba 1 carta. Cuenta para el título *Guardián del Reino*. |
| **Monumento** | 6 | 1 PV oculto. |
| **Ingenieros Reales** | 3 | 2 caminos o barcos gratis. |
| **Cosecha Abundante** | 3 | Toma 2 recursos cualesquiera de la banca. |
| **Gremio Mercante** | 3 | Monopolio: todos te entregan un recurso que nombras. |
| **Leva** | 3 | 1 Lancero gratis en una ciudad propia (respeta el límite de mando). |
| **Cartógrafo** | 2 | Revela 3 hexágonos de niebla a tu elección. |
| **Tregua** | 2 | Nadie puede atacar tus construcciones hasta tu siguiente turno. |

Se pueden **comprar varios Edictos y jugar varios en el mismo turno**. Como en el juego clásico, una carta comprada no se puede jugar hasta el turno siguiente (los Monumentos cuentan desde que se compran).

> No confundir con el **Decreto** de cada gobernante (§11): es su habilidad única, que se usa una vez por partida.

---

## 10. Victoria — Puntos (PV)

| Fuente | PV |
|---|---|
| Poblado | 1 |
| Ciudad | 2 |
| Monumento (carta) | 1 |
| **Ruta Comercial más larga** (≥5, contando caminos y barcos) | 2 |
| **Guardián del Reino** (más Capitanes jugados, ≥3) | 2 |
| **Mayor Ejército** (más unidades reclutadas en total, ≥5) | 2 |
| **Mayor Flota** (más barcos y galeones construidos, ≥5) | 2 |
| **Defensor del Reino** (mayor contribución contra una invasión, solo si están activadas) | 1 por invasión rechazada |

- Se gana al llegar a la meta de **15 PV o más** (configurable) **durante tu propio turno**.
- No hay eliminación: el jugador que pierde todo pasa al **Exilio** (§6.7) y sigue jugando.
- Los títulos cambian de dueño si otro jugador supera la marca (igual que la Ruta más larga).

---

## 11. Gobernantes (8)
Cada uno tiene una **pasiva permanente** y una **habilidad de Decreto** que se usa una vez por partida.

| Gobernante | Pasiva | Decreto (1 vez) |
|---|---|---|
| **Napoleón Bonaparte** | La Caballería cuesta 1 Lana menos. | *Grande Armée:* este turno todas tus unidades tienen +2 de movimiento. |
| **Simón Bolívar** | Puede reclutar Lanceros también en poblados, y su guarnición tiene +1 de defensa. | *Libertador:* una construcción tuya recupera toda su vida y las unidades enemigas adyacentes retroceden 1 paso (si tienen hueco detrás; si no, se quedan). |
| **César Augusto** | Los Lanceros cuestan 1 Lana menos y tienen +1 de fuerza. | *Calzadas de Roma:* construye 3 caminos gratis. |
| **Isabel I** | Los barcos de ruta cuestan solo Madera y los galeones tienen +1 de fuerza. | *Armada Real:* construye un galeón gratis (respeta el límite). |
| **Gengis Kan** | Los Arqueros tienen +1 de movimiento y sus saqueos roban +1 recurso. | *Horda:* recluta 2 Arqueros gratis en una ciudad. |
| **Cleopatra** | Comercio de Trigo 2:1 y de Esmeralda 3:1 desde el inicio. | *Tributo del Nilo:* cada rival te entrega 1 recurso de su elección. |
| **Carlomagno** | Al inicio elige un número (salvo el 7): cuando sale, cada construcción suya cosecha 1 más (antes el doble: ganaba demasiado en las simulaciones). | *Coronación:* mejora un poblado a ciudad pagando solo 2 Hierro. |
| **Pedro el Grande** | Comercio de Madera y Arcilla 3:1 desde el inicio. | *Ventana al Mar:* funda un poblado costero sin necesidad de camino conectado (pagando el costo normal). |

---

## 12. Módulos opcionales

### 12.1 Invasiones (piratas y bárbaros)
- **Barra de amenaza:** avanza 1 casilla al inicio de cada ronda (también en la primera). Al llegar a **7** hay invasión y la barra vuelve a 0.
- Los invasores se **alternan**: primero llegan los **piratas** por mar, luego los **bárbaros** por tierra, y así sucesivamente.
- **Fuerza del invasor** = número total de ciudades en juego. Sin ciudades no hay nada que atacar y se marchan.
- **Defensa de cada reino** = fuerza de sus unidades en sus propias ciudades, más:
  - contra **piratas**: la fuerza de sus galeones;
  - contra **bárbaros**: +1 por cada muralla.
- **Victoria de los defensores** (defensa total ≥ fuerza): quien más aportó gana *Defensor del Reino* (+1 PV, acumulable). Si hay empate en lo más alto, cada empatado recibe 1 Edicto del mazo.
- **Derrota:** cada reino con ciudades que menos aportó (los empatados también) degrada su ciudad más dañada a poblado y pierde su muralla. El Último Bastión resiste y no se degrada.
- La interfaz muestra la barra, quién viene y la comparación defensa/fuerza en el panel de turno. La invasión se anuncia en su propia ventana.

### 12.2 Cartas de evento (se revela 1 al inicio de cada ronda)
Mazo de 16 cartas (2 de cada), barajado con la semilla del mapa; al agotarse se vuelve a barajar. Los efectos «de ronda» duran hasta que empieza la siguiente.

| Carta | Efecto |
|---|---|
| 🌾 **Cosecha dorada** | Todos los reinos reciben 1 Trigo. |
| 🐀 **Peste** | Quien tenga más de 7 cartas pierde 2 del recurso que más acumula. |
| ⛈ **Tormenta** | Esta ronda los galeones no navegan y los barcos de ruta no se mueven. |
| 🎪 **Feria del Reino** | Esta ronda todos comercian con la banca a 3:1 (o mejor). |
| 🔥 **Rebelión** | El reino con más PV visibles pierde 1 de vida en cada construcción (nunca baja de 1). Si hay empate, no pasa nada. |
| 🌬 **Vientos favorables** | Esta ronda los galeones tienen +1 de movimiento. |
| 💎 **Hallazgo de vetas** | Cada ciudad junto a una mina da 1 Esmeralda a su dueño. |
| 🕊 **Paz del Rey** | Esta ronda nadie puede atacar (combate, asedio, destruir caminos, duelo naval ni hundir barcos). |

---

## 13. Arquitectura técnica (propuesta)

| Capa | Tecnología |
|---|---|
| Cliente | TypeScript, Vite, Three.js (low-poly y luz estilizada) |
| UI | HTML/CSS superpuesto (sin framework al inicio; se puede pasar a Svelte o React si crece) |
| Servidor | Node.js, WebSockets (`ws` o Colyseus) con un **servidor autoritativo** |
| Reglas | Paquete `shared/` en TS puro (motor de reglas determinista) que usan el servidor y la IA |
| IA | Heurísticas por prioridad en el servidor (expandir, construir, comerciar, defender) |
| Persistencia | Estado de la partida en memoria, más un snapshot en JSON para reconectar |

**Principio clave:** el **motor de reglas** es puro y determinista (estado + acción → nuevo estado) y no depende de Three.js. Así se puede probar con tests, la IA lo usa directamente y el servidor valida cada acción.

### Hoja de ruta
1. ✅ Prototipo del mapa procedural en 3D con niebla individual.
2. ✅ Grafo de vértices y aristas y colocación de poblados, ciudades, caminos y barcos. Incluye la colocación inicial en serpiente, los dados, la producción, los costos, los límites y la exploración con recompensa (`src/shared/board.ts` y `src/shared/game.ts`, con tests).
3. ✅ Motor de reglas: Forajido (descarte con 7, mover y robar), comercio con la banca (puertos y pasivas) y entre reinos, y pasivas económicas de Isabel, Cleopatra, Carlomagno y Pedro.
4. *(Se mueve al final: ver el paso 11.)*
5. ✅ Unidades, combate, saqueo y Último Bastión: reclutamiento con límite de mando, movimiento por vértices y aristas, combate con ventaja de tipo y dados, vida y regeneración, murallas, saqueo con protección de 2 rondas, destruir caminos, Último Bastión y Exilio con refundación (`src/shared/army.ts`, con tests).
6. ✅ Mar, Edictos, títulos y victoria. Incluye galeones (bloqueo, duelo naval, hundir barcos en el extremo abierto), barcos de ruta movibles (1 por turno) y el mazo de 38 Edictos Reales (se juegan desde el turno siguiente; el Capitán, también antes de tirar). Cuenta los 4 títulos de 2 PV, +1 Esmeralda por el primer poblado en cada isla satélite, y la victoria al llegar a la meta en tu turno. El código está en `src/shared/fleet.ts`, `edicts.ts` y `titles.ts`, con tests.
7. ✅ Gobernantes y lobby. La pantalla de inicio tiene 10 colores, los 8 gobernantes en figura 3D animada y el número favorito de Carlomagno. Las 8 pasivas y los 8 Decretos funcionan en el motor (`src/shared/decrees.ts`, con tests). Los Decretos de construcción dejan un vale que se gasta al construir, y el Tributo del Nilo pide a cada rival, por turnos, que elija su recurso.
8. ✅ IA sencilla: reglas fijas y codiciosas, sin búsqueda (coloca, construye, comercia con la banca, juega Edictos y Decretos simples, recluta ante invasiones). Cada reino se marca como persona o IA en la sala.
9. ✅ Módulos opcionales: cartas de evento e invasiones de piratas y bárbaros (`src/shared/modules.ts`, con tests).
10. ✅ Pulido (primera pasada): efectos de sonido sintetizados con botón de silencio, piezas nuevas que aparecen con un rebote, y balance con simulaciones entre IAs (Carlomagno pasa de cosecha doble a +1 por construcción). Los gobernantes militares solo se podrán equilibrar con partidas de personas, porque la IA no usa el ejército.
11. Servidor en línea: salas, reconexión y temporizador. Va al final, con el juego completo y probado en local.

---

## 14. Preguntas abiertas
1. ¿Se puede comerciar con jugadores fuera del propio turno?
2. ¿Cuál es el nombre definitivo?
3. Exilio: ¿se pierden también los Edictos sin jugar, o se conservan (como propone este documento)?

**Resueltas:** la niebla es individual (§3.3) y el Último Bastión que cae pasa a Exilio (§6.7).
