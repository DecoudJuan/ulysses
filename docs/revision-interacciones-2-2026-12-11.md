# Segunda revisión de interacciones de la web app (11/12)

**Veredicto: se entrega con pendientes.** El flujo principal anda: chat, pagos, congelar y los Ajustes con varias pestañas a la vez. Pero hay tres cosas que pueden fallar delante del jurado. Los links de aprobación del MCP abren la landing. La página `/ajustes` puede dejar al usuario encerrado o sacarlo de la app. Y un pago grande que espera la firma vence sin aviso. Ninguna pide tocar los validadores.

Revisado sobre `main` en `19cf497`. No se cambió código. Las rutas son relativas a `frontend/src` salvo que diga otra cosa. Los hallazgos de la primera revisión que ya están arreglados no se repiten. Los que siguen abiertos se marcan "(sigue de la 1ª)".

Cada hallazgo dice **dónde**, **qué ve el usuario**, **por qué** y **arreglo**.

---

## Verificado leyendo el código

### Crítico

#### C1. Los links de aprobación del MCP abren la landing, no la app

- **Dónde:** `deployments/preprod.json:97` (`"app": "https://ulysses-wallet.pages.dev"`), `off-chain/src/mcp.ts:573`, `off-chain/src/ulysses/queue.ts:86` (`approvalLink`), `mcp/build.mjs:31` (copia ese JSON al paquete), `main.tsx` (en modo landing sólo existen la landing y las páginas legales).
- **Qué ve el usuario:** un agente conectado por MCP pide un pago grande y el dueño recibe `https://ulysses-wallet.pages.dev/approve#wallet=…&tx=…`. El link abre la landing. No hay forma de aprobar. El texto del MCP también dice que se aprueba "in the Ulysses app (https://ulysses-wallet.pages.dev)".
- **Por qué:** con el redeploy, la landing quedó en `ulysses-wallet.pages.dev` y la demo pasó a `demo-ulysses-wallet.pages.dev` (`Justfile:81`, `Landing.tsx:10`), pero `record.app` sigue apuntando al dominio viejo. El paquete `ulysses-wallet` 0.4.0 lleva esa copia adentro (`mcp/dist/deployments/preprod.json`).
- **Arreglo:** poner `"app": "https://demo-ulysses-wallet.pages.dev"` en `deployments/preprod.json`, reconstruir el MCP y publicar un 0.4.1. Como red de seguridad, en la landing: si la ruta es `/approve` y hay hash, redirigir a la demo conservando el hash. Actualizar también el README (`:59`, `:143`, `:204`) y el comentario de `Justfile:72`, que nombra `--project-name ulysses-wallet` para los secretos de la demo. Si `ACCESS_CODES` quedó cargado sólo en el proyecto viejo, la demo nueva rechaza todo (ver "No pude verificar").

### Alto

#### A1. `/ajustes` al recargar o al abrirlo de un link: "Volver" no vuelve o saca de la app

- **Dónde:** `App.tsx:72-79` (`setSettingsFocus` / `closeSettings`), `:240-243`, `:309`.
- **Qué ve el usuario:**
  1. Abre `/ajustes` en una pestaña nueva, o recarga ahí. "Volver", Escape y "Firmar" (que al terminar llama a `onClose`) ejecutan `history.back()`. Si no hay una entrada anterior, no pasa nada: queda encerrado en Ajustes. Además, después de firmar con éxito la página no se cierra y sigue mostrando los cambios como pendientes (ver A3).
  2. Llegó desde la landing o desde otro sitio y recargó en `/ajustes`. "Volver" lo lleva a la página anterior, fuera de la app.
  3. Recarga en `/ajustes` sin Lace recordado. Ve las tarjetas, pero la URL sigue siendo `/ajustes`. Si toca "Ajustes" no se agrega una entrada al historial, así que "Volver" lo saca de la app.
  4. Cierra la wallet desde la pestaña Wallet. `setSettingsFocus(null)` no toca la URL, que queda en `/ajustes`. Si recarga, vuelve a Ajustes.
- **Por qué:** `closeSettings` decide según el `pathname` y no según si fue la app la que agregó esa entrada al historial.
- **Arreglo:** guardar en el estado de la entrada que la agregó la app (`history.state?.ajustes`). Si existe, `history.back()`. Si no, `history.replaceState(null, "", "/")` y `setSettingsFocusRaw(null)`. Usar la misma salida en `closeWallet` y cuando quien mira no es dueño.

#### A2. Un pago grande pendiente vence en minutos y el banner no lo avisa

- **Dónde:** `agent/executeUlyssesTool.ts:226-254` (`requestApproval` arma la tx en el momento), `off-chain/src/ulysses/wallet.ts:84` (validez de 10 min), `:228-231` (corta en el fin del período de una hora), `:244-260` (`clauseValidity` la achica al cierre de §10 y al vencimiento de §12), `App.tsx:379-423`.
- **Qué ve el usuario:** el agente pide 15 tADA para la GPU a las xx:55. El dueño aprueba a las xx:58 o 15 minutos después. La red lo rechaza y el historial muestra "Rechazada" con "No se pudo enviar el pago." o "La wallet rechazó este pago.". Nadie le explicó que el pedido tenía plazo. Con §10 activa, el plazo puede ser todavía más corto: se corta cuando cierra la franja horaria.
- **Por qué:** la tx parcial se firma por el agente al pedirla (#34) con un rango de validez fijo. `OutsideValidityInterval` no coincide con ningún patrón de `classifyRaw` (`lib/userMessage.ts:89-96`), así que cae en el mensaje genérico.
- **Arreglo:** guardar `validUntil` en el `ApprovalRequest` (sale del rango con el que se construyó) y mostrarlo en el banner ("Vence a las 14:59"). Al vencer, deshabilitar "Aprobar" y ofrecer "Pedir de nuevo", que reconstruya la tx con `buildBigPayment`. Agregar a `classifyRaw` el patrón `OutsideValidity|validity interval` con el texto "El pedido venció antes de la firma: pedile al agente que lo arme de nuevo.". Lo mismo en `ApprovalPage.tsx`.

#### A3. Ajustes firma sobre reglas leídas al abrir la página (sigue de la 1ª, M9) y no se puede reintentar si la confirmación tarda

- **Dónde:** `components/SettingsModal.tsx:219-229` (`activeRules` una sola vez, al montar), `:473-571`, `:543-551`.
- **Qué ve el usuario:**
  - Ahora Ajustes es una página y es normal dejarla abierta mientras el agente paga o el polling de 20 s trae cambios. La firma se arma con `from: currentRules`, que puede estar viejo. El builder falla y el usuario ve "La red rechazó el cambio" o "Los límites de fábrica rechazaron este cambio".
  - Si la red tarda más de 120 s en confirmar, el botón vuelve a "Firmar con Lace" con los mismos cambios pendientes. Si lo toca otra vez, firma sobre reglas que ya cambiaron.
- **Arreglo:** volver a llamar a `activeRules` adentro de `confirmAndSign`, después de `settleChain`. Si difiere de `currentRules`, mostrar "Las reglas cambiaron mientras editabas: revisá" y recalcular. Cuando la confirmación tarda, dejar la revisión en un estado final ("Enviado, esperando la red") sin el botón de firmar.

#### A4. Los filtros del historial no se pueden usar con teclado ni con lector de pantalla

- **Dónde:** `components/HistoryColumn.tsx:376-438` (`FilterDropdown`).
- **Qué ve el usuario:** con Tab llega al botón "Estado" y lo abre, pero las opciones son `<li role="option" onClick>`. No reciben foco y no responden a flechas ni a Enter. Un usuario de teclado no puede filtrar. El lector anuncia una lista sin selección activa.
- **Arreglo:** lo más corto es volver a un `<select>` nativo con estilo propio. Si no, aplicar el patrón listbox: `tabIndex`, `aria-activedescendant`, flechas, Enter, Escape y devolver el foco al botón al cerrar.

### Medio

#### M1. Escape, "Volver" o el botón atrás descartan los cambios sin firmar sin preguntar

- **Dónde:** `SettingsModal.tsx:233-238` (Escape en todo el documento), `:656-662`, `App.tsx:80-84`.
- **Qué ve el usuario:** arma cuatro cambios en tres pestañas y apreta Escape (por ejemplo, para cerrar el selector de fecha de §12) o el botón atrás del navegador. La página se va y pierde todo. En el modal tenía sentido; en una página no.
- **Arreglo:** con `hasPending`, pedir confirmación ("Tenés N cambios sin firmar. ¿Salir igual?"). En la variante página, no cerrar con Escape.

#### M2. Página Ajustes en blanco mientras carga la wallet o si falla la lectura

- **Dónde:** `App.tsx:566` y `:626`, `SettingsModal.tsx:240` (`if (!wallet) return null`).
- **Qué ve el usuario:** recarga en `/ajustes` como dueño. Las tarjetas se ocultan y Ajustes no dibuja nada hasta que llega `wallet`. Si la lectura falla, queda sólo el aviso de error, sin "Volver".
- **Arreglo:** mostrar el encabezado con "Volver" y un esqueleto mientras `wallet` es null.

#### M3. Pasar a página no movió el foco

- **Dónde:** `App.tsx:566-640`, `SettingsModal.tsx:636-663`.
- **Qué ve el usuario:** con teclado toca "Ajustes". El botón desaparece y el foco cae al `body`. Al volver, el foco tampoco regresa al botón. El lector no anuncia el cambio de pantalla.
- **Arreglo:** al montar, foco en el `h2` (con `tabIndex={-1}`). Al cerrar, foco en el botón "Ajustes" de la tarjeta del contrato. Actualizar `document.title` a "Ajustes · Ulysses".

#### M4. Pestañas y opciones con roles ARIA a medias

- **Dónde:** `SettingsModal.tsx:668-690` (tablist sin `aria-controls`, tabpanel sin `aria-labelledby`, sin flechas), `:735-751` y similares (`role="radio"` sin `radiogroup` ni flechas), `:873-895` (sub-switch Lista / Tope por comercio).
- **Qué ve el usuario:** con lector de pantalla oye "pestaña" y "botón de opción", pero no funcionan como tales. Tab recorre los 25 botones de opciones uno por uno.
- **Arreglo:** o roles completos (flechas, roving tabindex, `radiogroup` con `aria-labelledby` apuntando al `h3`), o sacar los roles y usar `aria-pressed`.

#### M5. Mensajes en blanco para §10, §11 y §12 cuando frena la red

- **Dónde:** `lib/userMessage.ts:13-25` (`CLAUSE_TEXT` no tiene `hours`, `payCount` ni `expired`), `agent/executeUlyssesTool.ts:611`, `App.tsx:407`.
- **Qué ve el usuario:** un pago pasa el precheck y la franja cierra antes de llegar al bloque, o el dueño aprueba fuera de horario. El chat y el historial dicen "Frenada §10: La wallet rechazó este pago.". El número de cláusula es correcto, pero la explicación es genérica.
- **Arreglo:** copiar a `CLAUSE_TEXT` las tres líneas que ya existen en `CLAUSE_PRECHECK_MESSAGES` (`executeUlyssesTool.ts:468-470`). Mejor todavía: que haya una sola tabla.

#### M6. Tope del comercio nuevo: lo que se escribe no siempre se firma, y el texto de §9 se contradice

- **Dónde:** `SettingsModal.tsx:487-499`, `:937-939`, `:969-992`, `:1014-1018`, `:1046-1051`, `:276-280`, `:367`.
- **Qué ve el usuario:**
  - Escribe 20 con un tope por período de 20. El comercio queda con "tope general" sin ningún aviso. Si después baja el período a 10 en Topes, el 15 que había escrito se descarta en silencio.
  - En "Tope por comercio", el input acepta hasta el techo de fábrica (80) y el texto dice "hasta 80", pero la validación usa el tope vigente (20). Si escribe 30, ve al mismo tiempo "entre 1 y 80" y "§9 Ningún comercio puede tener un tope mayor al del período (20 tADA)".
  - En la pestaña Cláusulas, §9 figura "Agregar" (apagada) aunque el comercio nuevo con tope propio la va a encender al firmar. Al revés también: si quita §9 y agrega un comercio con tope, §9 queda encendida sólo para ese comercio.
  - Si quita un comercio que tenía tope propio y en el mismo cambio agrega otro con tope, el tope del quitado queda en §9 y la tarjeta del contrato lo sigue mostrando.
- **Arreglo:** usar `effCap` en el `max`, en la ayuda y en el mensaje. Si el tope del nuevo es mayor o igual al del período, avisarlo en la fila ("igual al general: no hace falta"). Incluir los comercios nuevos en `draftToggles.merchantCaps`. En `confirmAndSign`, filtrar `removedMerchants` al rearmar §9.

#### M7. Las cláusulas que se nombran en la tarjeta del contrato esconden el dato en un `title`

- **Dónde:** `components/ContractCard.tsx:253-262`.
- **Qué ve el usuario:** en el celular o con teclado no hay forma de ver "Lleva 3 de 10 en este período" (§11), lo que ya cobró cada comercio (§9), la franja en UTC (§10) ni los nombres de los comercios (§2). Sólo aparecen con el mouse encima.
- **Arreglo:** que cada línea sea un `<details>` o un botón que despliegue `detail`. Como mínimo, mostrar el conteo de §11 en el texto principal ("3 de 10 pagos por hora").

#### M8. Los nombres de los comercios agregados en Ajustes sólo existen en el navegador del dueño

- **Dónde:** `lib/merchantMeta.ts` (localStorage), `executeUlyssesTool.ts:124` y `:508`, `ContractCard.tsx:35-37`.
- **Qué ve el usuario:** el dueño agrega "Panadería". En la máquina del jurado, el contrato, el historial y el filtro por comercio muestran `addr_test1…`. El agente recibe `name: null` en `get_rules` y "Pagale a Panadería" no resuelve.
- **Arreglo:** para la demo, documentar que los comercios se agregan desde la máquina que se va a mostrar. Más adelante, guardar los nombres en el servicio de cola o en el datum.

#### M9. Texto engañoso para visitantes sobre el historial (sigue de la 1ª, M3)

- **Dónde:** `App.tsx:612`.
- **Qué ve el usuario:** "Las reglas y el historial se leen igual de la cadena." Las reglas sí se leen de la cadena. El historial sale de localStorage: en otro navegador aparece vacío.
- **Arreglo:** "Las reglas se leen de la cadena. El historial es el de este navegador."

#### M10. Las páginas legales y la técnica se declaran copia de la home (SEO)

- **Dónde:** `vite.config.ts:11-37` (`LANDING_HEAD` va en el único `index.html`), `LegalPage.tsx:144`, `frontend/Justfile` (el sitemap lista `/privacidad`, `/terminos`, `/cookies` y `/technical`).
- **Qué ve el usuario (o Google):** `/privacidad` sirve `canonical` hacia `/`, con el título y la descripción de la home y `og:url` de la home. El título cambia recién con JS y el canonical no cambia nunca. Google puede descartarlas del índice aunque estén en el sitemap. Compartidas por WhatsApp, muestran la tarjeta de la home.
- **Arreglo:** en `LegalPage`, actualizar `link[rel=canonical]`, `meta[name=description]` y `og:url`. Mejor: generar un HTML por ruta legal en el build (un `index.html` por carpeta).

### Bajo

- **B1. Interruptor de congelar con semántica invertida.** `components/FreezeToggle.tsx:248-251`: `aria-label="Congelar wallet"` con `aria-checked={!frozen}`. El lector dice "Congelar wallet, activado" justo cuando no está congelada. Usar `aria-label="Wallet activa"` o invertir `aria-checked`. El popover no se cierra con Escape ni al tocar afuera, y no recibe foco.
- **B2. Orden de tabulación distinto del visual.** En escritorio el contrato está a la izquierda, pero en el DOM va después de la tarjeta del agente (`App.tsx:568-587`, `.col-left { display: contents }`). Tab recorre agente, contrato, chat e historial. Poner `ContractCard` primero en el DOM; el grid ya lo ubica.
- **B3. La tarjeta del contrato reserva el alto de 12 cláusulas también en el celular.** `theme-cards.css:1281-1284` (`min-height: calc(12 * 37px)` fuera de media query). Con las 9 del deploy actual quedan unos 110 px vacíos al final de la página. En el celular sigue última, después del historial (sigue de la 1ª, M12). Limitar el `min-height` a `min-width: 1024px`.
- **B4. El conteo "N cláusulas" mezcla lo que rige con lo que es fijo.** `ContractCard.tsx:46-53` y `:231`. Con el deploy actual muestra "9 cláusulas": §1-§9, sin §10-§12. §3, §6 y §7 se cuentan siempre, y §1 aparece aunque no haya tope. Es coherente con "sólo lo que rige", pero el pitch habla de 12. Si se menciona en el video, decir "12 cláusulas posibles, 9 activas en esta wallet" o mostrar "9 de 12".
- **B5. "por hora" fijo en la pestaña Cláusulas.** `ClausesTab.tsx:31,83,97`, `SettingsModal.tsx:709`. Coincide con el deploy (`intervalMs: 3600000`), pero si cambia el intervalo queda mal. Usar `per(intervalMs)` como en la tarjeta del contrato.
- **B6. El aviso de §10 usa la hora en que se abrió la página.** `SettingsModal.tsx:185` y `:1107`. Con la página abierta un rato, "Ahora está fuera de esa franja" se calcula con un `now` viejo. Usar `Date.now()` al renderizar.
- **B7. El conteo "frenados" incluye los rechazados por el dueño.** `HistoryColumn.tsx:242` y `:272`. "Rechazado por vos" entra en "Frenados". Contarlos aparte o renombrar el filtro a "No salieron".
- **B8. Inglés en lo técnico.** Las claves del JSON de "Ver la respuesta" (`capRemaining`, `agentKeyExpires`) y el título de `/technical` en español ("Technical details" en `LegalPage.tsx:23`, con un solo `technical.md`). Aceptable para el jurado; si sobra tiempo, poner "Detalles técnicos" en la versión ES.
- **B9. La demo no tiene inglés.** La landing arranca en inglés (`lib/lang.ts`) y "Try the demo" lleva a una app sólo en español. Avisarlo en el botón ("Demo in Spanish") o pasar `?lang=en` aunque la app lo ignore todavía.

---

## Revisado y sin problemas

- Cambios que mezclan pestañas (tope + comercio nuevo con tope propio + §10-§12) se arman en una sola tx en `confirmAndSign`. La revisión lista cada cambio y avisa cuando se reemplazan varias franjas o vencimientos (`SettingsModal.tsx:596-606`).
- Cruces de §5, §8 y §9 con el tope por período, y de §12 con el reloj (10 min mínimo): bloquean "Revisar y firmar".
- El precheck de §10, §11 y §12 corre antes que el de §5 (`off-chain/src/ulysses/wallet.ts:448-466`): un pago fuera de horario no llega a pedir firma.
- El system prompt (`server/agentRoute.ts:19-38`) nombra §8-§12, explica UTC contra hora argentina y prohíbe repetir un pago pendiente. `get_rules` devuelve horario, conteo, vencimiento y topes por comercio.
- Congelar y descongelar: estado "Congelando…", espera de confirmación y registro en `settleChain` (C1 de la 1ª, arreglado). La aprobación se deshabilita mientras se firma y sale de la cola antes de firmar (C3 de la 1ª, arreglado).
- Landing sin `animation-timeline` (Safari, Firefox): las animaciones de scroll están dentro de `@supports`. Sin soporte, `#como` y `#por-que` quedan en su tamaño final. `[data-reveal]` tiene alternativa si falta `IntersectionObserver` y respeta `prefers-reduced-motion`. `:has()` y `backdrop-filter` (con prefijo) andan en Safari 15.4 o posterior.
- La demo sirve `noindex` y `lang="es"`. La landing tiene canonical, OG, Twitter y JSON-LD, más `robots.txt` y `sitemap.xml`.

---

## No pude verificar sin navegador ni Lace

- **Que el gate de acceso funcione en `demo-ulysses-wallet`** y que `?lace=1` sobreviva al formulario del código. Si el middleware redirige sin la query, la conexión automática que promete "Entrar con Lace" no ocurre. Probar en una ventana de incógnito desde la landing.
- **Recargar en `/ajustes` en Cloudflare Pages.** La demo no tiene `404.html`, así que Pages debería servir `index.html` (modo SPA). Confirmarlo en el dominio real.
- **Escape dentro del selector nativo de `datetime-local`.** Si el evento llega al `document`, cierra Ajustes y se pierden los cambios (M1). Depende del navegador.
- **El mensaje real del nodo con una aprobación vencida** (A2): confirmar que dice `OutsideValidityInterval` para elegir el patrón.
- **Los tres layouts** (más de 1280 px, 1024-1279 px y celular) con 12 cláusulas activas: textos truncados con `ellipsis` en la columna de 260 px (por ejemplo, "Llave vence 13 dic., 14:00"), y la página Ajustes con las pestañas en fila horizontal por debajo de 900 px.
- **Safari:** el `datetime-local` y el `input type="number"` del tope del comercio. Safari deja escribir letras en ese input, y el botón "Agregar" se deshabilita sin explicar por qué.
- **Contraste** de `.contract-hint`, `.muted` y las etiquetas `choice-tag` sobre las tarjetas blancas al 86 % encima de las fotos. Medirlo con axe.

---

## Orden sugerido antes del domingo

1. C1: cambiar `app` en `preprod.json`, republicar el MCP y redirigir `/approve` desde la landing.
2. A1: salida de `/ajustes` sin depender de `history.back()`.
3. A2: vencimiento visible en el banner de aprobación y mensaje claro.
4. M5 y M9: cambios de texto de cinco minutos.
5. A3, A4 y M1 si queda tiempo. El resto, después de la entrega.
