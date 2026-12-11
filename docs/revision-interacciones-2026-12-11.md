# Revisión de interacciones de la web app (11/12)

**Veredicto: se entrega con pendientes.** Hay tres problemas que pueden romper la demo en vivo (congelar, chat trabado después de un error, aprobación de pagos grandes) y varios lugares donde la UI muestra un estado viejo o promete algo que el contrato no hace. Ninguno pide tocar los validadores; casi todo se arregla en `frontend/src`.

Revisado sobre `main` en `1e50a67` (después de #59). No se cambió código. Las rutas son relativas a `frontend/src` salvo que diga otra cosa.

Cómo leer cada hallazgo: **dónde**, **qué ve el usuario**, **por qué** (cómo fluye el estado) y **arreglo**.

---

## Verificado leyendo el código

### Crítico

#### C1. Congelar no se ve, no avisa que está en curso y un pago inmediato no muestra §4

- **Dónde:** `App.tsx:175-191` (`toggleFreeze`), `components/FreezeToggle.tsx:41` y `:47-52`.
- **Qué ve el usuario:** toca "Congelar ya", firma en Lace y el interruptor sigue en "Activo". El agente sigue en "reposo" y la cláusula §4 dice "Se puede congelar". No hay ningún "Congelando…". Si en ese rato le pide un pago al agente, el pago sale o falla como "Rechazada" con un mensaje de la red en inglés, en vez de "Frenada §4". El popover promete "Se aplica al instante".
- **Por qué:** `toggleFreeze` manda la tx y llama a `refreshWallet()` sin esperar la confirmación. Koios todavía no indexó el bloque, así que `readWallet` devuelve el UTxO anterior, con `frozen: false`. Después nada vuelve a leer la wallet hasta el próximo pago, una tool `get_*` o el fin del período. El precheck del agente usa ese `wallet` viejo y lo deja pasar. `settleChain` (`agent/executeUlyssesTool.ts:125`) sólo espera pagos del agente que estén en el historial: no ve la tx del dueño. Entonces el pago se arma sobre el UTxO que el freeze ya gastó y el nodo lo rechaza por input gastado. Eso cae en `clause: "unknown"`, o sea "Rechazada". Si el dueño, al no ver el cambio, toca de nuevo, `freezeRules` agrega una segunda regla vacía y el builder falla con "The factory limits rejected this change." (`adminError`, en inglés). Tampoco hay timeout si Lace no abre su ventana: queda colgado sin ninguna señal.
- **Arreglo:** estado `freezing` en App. Mientras dura: interruptor deshabilitado con "Congelando…" o "Descongelando…" y, en lo posible, `AgentState` en "pausado". Esperar `waitForTxConfirmation(txHash)` y recién ahí releer. Guardar el txHash del dueño en una lista de "tx pendientes" que `settleChain` también espere. Mientras haya un freeze en vuelo, frenar los pagos con un mensaje claro ("Estás congelando la wallet, esperá a que la red lo confirme"). Cambiar el texto del popover a "Tarda unos segundos: lo confirma la red". Poner el mismo timeout de 180 s que tiene `SettingsModal.tsx:348-361`.

#### C2. Después de cualquier error, el chat queda trabado en "Trabajando…"

- **Dónde:** `components/ChatColumn.tsx:36` (`busy = chat.status !== "ready"`), `:110-113`; `agent/useUlyssesChat.ts:26-62` (`onToolCall` sin try/catch).
- **Qué ve el usuario:** si `/api/chat` falla (OpenRouter caído o con rate limit, un corte de red) o si una tool tira una excepción, aparece el error en rojo y el input queda deshabilitado con el botón en "Trabajando…" para siempre. El agente queda en "pensando". La única salida es tocar un chip de sugerencia o recargar.
- **Por qué:** el SDK (`ai` 7.1.4) deja `status = "error"` hasta que alguien llame a `clearError()` o mande otro mensaje, y la UI toma todo lo que no sea `"ready"` como ocupado. Además, `executeUlyssesTool` no captura las excepciones de `readWallet` (`get_balance`, `get_rules`, `pay`, `payWithGuards:141`) ni las de `fetchPaid` (red caída o timeout de 90 s en `x402.ts`, `payServiceViaX402:198`). Cuando una falla, la excepción sube por `onToolCall`, el SDK pasa a "error" y la tool queda en `input-available`, con "…" para siempre. Es probable (no lo verifiqué en vivo) que esa tool call sin resultado haga fallar los mensajes siguientes contra el modelo, porque el proveedor exige una respuesta para cada tool call.
- **Arreglo:** `busy = chat.status === "submitted" || chat.status === "streaming"`. En `onToolCall`, envolver todo en try/catch y, ante cualquier excepción, llamar a `addToolOutput({ state: "output-error", errorText: "No pudimos leer la red. Probá de nuevo." })`. Mostrar `chat.error` traducido y con un botón "Reintentar" que llame a `chat.clearError()` o a `chat.regenerate()`.

#### C3. Aprobación de un pago grande: el "Rechazada" de más (#39) y otras fallas del mismo flujo

- **Dónde:** `App.tsx:265-328` (`approveRequest`), `:372-381` (banner), `agent/executeUlyssesTool.ts:146-155` y `:428-446`, `agent/useApprovalQueue.ts:13`, `components/ChatColumn.tsx:127-136`.
- **Qué ve el usuario:** aprueba los 15 tADA de GPU y, además del pago aceptado, aparece otro intento del mismo pago como "Rechazada" o "frenado §1". En el chat, la tool de un pago pendiente dice "Pagó" (también cuando el resultado es un error). El agente nunca se entera de la aprobación: el chat queda en "esperá su decisión".
- **Por qué (tres caminos que llevan al mismo síntoma, en orden de probabilidad):**
  1. El botón "Aprobar con Lace" no se deshabilita mientras se firma: el pedido sale de la cola recién en el `finally` (`App.tsx:324`). Cuando la ventana de Lace se abre detrás del navegador, el dueño vuelve a tocar el botón y se arma un segundo pago. Ese segundo pago falla por input gastado ("Rechazada") o por el tope ("frenado §1").
  2. El camino de aprobación no registra nada en `payGuard`: `beginPay` sólo se llama en `runPayment`. Si el modelo vuelve a llamar `use_gpu`, por ejemplo cuando el usuario pregunta "¿y?", entra un segundo pedido idéntico a la cola ("Hay 1 pedidos más en espera"). El dueño aprueba el segundo y el tope lo frena. El prompt (`server/agentRoute.ts:29-30`) prohíbe reintentar un pago frenado, pero no dice nada de uno pendiente, y el agente nunca recibe el resultado.
  3. `approveRequest` no pasa por `settleChain`. Si un pago anterior del agente todavía no se confirmó, `buildPay` arma la tx sobre el UTxO ya gastado: falla, queda como "Rechazada" y el mensaje es del ledger, en inglés.
- **Arreglo:** estado `approving` que deshabilite los dos botones del banner y muestre "Firmá en Lace…", con timeout de 180 s. Sacar el pedido de la cola antes de firmar (y devolverlo si Lace lo rechaza). Deduplicar en `useApprovalQueue.request` por `to + lovelace` y registrar el intento en `payGuard`. Llamar a `settleChain` antes de `buildBigPayment`. Al terminar, avisarle al chat con `chat.sendMessage` o con un mensaje del sistema ("El dueño aprobó: pago enviado, tx …"). Agregar al prompt: "Si un pago quedó pendiente de aprobación, no lo vuelvas a pedir: esperá a que el dueño decida". En `TOOL_LABEL`, el texto tiene que depender del resultado: "Pidió aprobación" si el status es `pending_approval`, "Intentó pagar" si es `output-error` y "Pagó" sólo si hay txHash.

### Alto

#### A1. El presupuesto y las cláusulas quedan viejos después de cada pago y no se ven los cambios hechos desde otro equipo

- **Dónde:** `agent/executeUlyssesTool.ts:402` (`readWallet` inmediatamente después de `submit`), `:451-456` (`trackConfirmation` sólo actualiza el historial), `App.tsx:317` y `:187`. No hay polling.
- **Qué ve el usuario:** paga 5 tADA y la tarjeta del agente sigue diciendo "20 / 20 tADA". La barra no se mueve. §9 no suma lo gastado. En Ajustes, el tope por período aparece habilitado aunque ya gastó; el dueño elige otro, firma y la fábrica lo rechaza. Si le pregunta al agente "¿cuánto me queda?" enseguida, `get_balance` contesta con el saldo anterior. Si el dueño congela o cambia reglas desde otro equipo, la pantalla del jurado no se entera hasta recargar o hasta que termine la hora.
- **Por qué:** todas las lecturas se hacen justo después de mandar la tx, antes de que esté en un bloque. Cuando llega la confirmación, se actualiza la fila del historial pero no `wallet`. La wallet sólo se relee al montar, cuando termina el período, en tools `get_*` y en el próximo pago.
- **Arreglo:** en `trackConfirmation`, cuando la tx confirma, llamar a `readWallet` y después a `onWalletChange`. Lo mismo en freeze, aprobación y cierre. Sumar un polling liviano: `readWallet` cada 20-30 s con la pestaña visible (`document.visibilityState`).

#### A2. Quitar el último comercio congela la wallet, y descongelarla borra la lista de comercios en la cadena

- **Dónde:** `components/SettingsModal.tsx:306-312` y `:334`, `ulysses/rules.ts:38-45` (`withoutMerchant`) y `:13-15` (`unfreezeRules`), `on-chain/validators/ulysses_admin.ak:176-192` (`has_required` sólo exige la comisión).
- **Qué ve el usuario:** en Comercios quita los tres comercios y firma. La wallet aparece "Congelada" sin que la haya congelado. Si después toca "Descongelar", la wallet queda sin la cláusula §2. En pantalla no se ve nada raro: el contrato muestra "0 comercios" y el precheck del navegador sigue frenando. Pero en la cadena el agente puede pagarle a cualquier dirección, dentro del tope. Lo pueden aprovechar el ataque "Mandar todo a un desconocido" (que no pasa por el precheck), el MCP o cualquiera que tenga la llave. También se pierde §3, que depende de la lista (ver A3).
- **Por qué:** una lista vacía es exactamente la regla de congelado. `readWallet` marca `frozen` si hay cualquier lista vacía, y `unfreezeRules` saca todas las listas vacías. La fábrica no exige que haya una regla de comercios.
- **Arreglo:** en Comercios, no dejar quitar el último ("Tiene que quedar al menos un comercio; para frenar todo, congelá la wallet"). En `unfreezeRules`, negarse a sacar la regla vacía si no queda ninguna lista con comercios. Más adelante, sumar `merchants` a `required_rules` en la fábrica, pero eso lo decide quien está tocando los contratos.

#### A3. El dueño puede agregar la llave del agente como comercio, y eso rompe §3

- **Dónde:** `components/SettingsModal.tsx:279-282`: `excludedAddresses` incluye la wallet y la dirección de recuperación, pero no la llave del agente (el comentario de `lib/address.ts:20` dice que sí debería estar). Contraste con `lib/clauses.ts` (§3) y con `ClausesTab.tsx` ("Parte de la wallet", "ningún dueño las puede sacar").
- **Qué ve el usuario:** pega la dirección del agente, se acepta y se firma. Desde ese momento, en la cadena el agente puede pagarse a sí mismo. Sólo lo sigue frenando el precheck del navegador, que el ataque "Pagarse a sí mismo" no usa. La UI sigue diciendo "Nunca a sí mismo".
- **Por qué:** en la cadena, §3 no es una regla propia: lo hace cumplir `merchant_only`, que mide el flujo de valor contra la lista (`merchant_only.ak:4-7`). Si la llave está en la lista, el agente puede pagarse.
- **Arreglo:** pasarle `agentAddress` (y su credencial de pago, comparando con `paymentCredentialOf`) a `SettingsModal` y sumarlo a `excludedAddresses`. Cambiar el texto de §3 a "La llave del agente nunca puede estar en la lista de comercios", que es lo que el contrato hace de verdad.

#### A4. Cualquier falla al armar un cambio de reglas se le atribuye al tope por período

- **Dónde:** `off-chain/src/ulysses/wallet.ts:651-652` (`buildUpdateRules` convierte cualquier error en `"admin"`), `components/SettingsModal.tsx:378-381`.
- **Qué ve el usuario:** agrega un comercio justo después de un pago y lee "Los límites de fábrica rechazaron este cambio. El tope por período sólo se cambia cuando el agente no gastó nada…", aunque no tocó el tope. La causa real puede ser un UTxO ya gastado, un error de red o la falta de un slot libre de comercios.
- **Por qué:** el catch de `buildUpdateRules` envuelve cualquier error del builder como `UlyssesError("admin")`, y el modal muestra el texto del tope para cualquier `admin`. Además, ni el modal ni `toggleFreeze` ni `closeWallet` esperan a que se confirmen los pagos pendientes del agente: no pasan por `settleChain`.
- **Arreglo:** en el modal, mostrar el texto del tope sólo si había `pendingCapAda` y `capLocked`. Si no, "La red rechazó el cambio; esperá unos segundos y probá de nuevo". Antes de armar cualquier tx del dueño, esperar los pagos del agente que estén en vuelo y limpiar la caché (lo mismo que hace `settleChain`). Si se puede, distinguir en `wallet.ts` el error de evaluación de un script del resto.

#### A5. Mensajes en inglés en la UI en español

- **Dónde:**
  - `off-chain/src/ulysses/wallet.ts:296-308` (`CLAUSE_MESSAGES`): llegan al chat como `Frenada §1: Over the budget of this period.` (`executeUlyssesTool.ts:408,419`) y al tooltip y la búsqueda del historial.
  - `wallet.ts:181`: "The wallet is closed or not created yet." aparece en `App.tsx:425` como "No pudimos leer la red: The wallet…".
  - `App.tsx:38-46` (`explain`): concatena la cadena de `cause` con el error crudo del ledger (hasta 600 caracteres) en `adminError`.
  - Errores de Lace (por ejemplo "user declined") en `SettingsModal.tsx:382` y en `WalletConnect.tsx` (tooltip de "Reintentar Lace").
  - `x402.ts:150,163,169`: `detail` en inglés en `executeUlyssesTool.ts:215,219`.
  - `chat.error.message` crudo en `ChatColumn.tsx:81`.
  - `loadError` en `SettingsModal.tsx:131`.
- **Arreglo:** un único `mensajeParaUsuario(err)` en `lib/` que mapee el `reason` de `UlyssesError` a los textos de `CLAUSE_PRECHECK_MESSAGES`, reconozca "declined/rejected" de Lace ("Cancelaste la firma en Lace") y deje el detalle técnico sólo en `console.error`. En el historial, guardar el texto en español.

### Medio

#### M1. El banner de aprobación les miente a los visitantes y se pierde al recargar

- **Dónde:** `agent/executeUlyssesTool.ts:152` ("Le avisé al dueño"), `App.tsx:357-385`, `agent/useApprovalQueue.ts` (estado en memoria).
- **Qué ve el usuario:** un jurado sin Lace pide la GPU. El agente dice que le avisó al dueño, pero el pedido sólo existe en esa pestaña: ningún dueño lo ve. El visitante puede tocar "Rechazar" y queda "rechazado por vos". Si recarga, el pedido desaparece sin dejar rastro en el historial.
- **Arreglo:** con `!isOwner`, cambiar el texto del banner ("Este pago necesita la firma del dueño. Si sos el dueño, conectá Lace") y ocultar "Rechazar", o renombrarlo a "Descartar". El mensaje de la tool tiene que decir "Queda esperando la firma del dueño en esta pantalla". Guardar la cola en `localStorage` y registrar una fila "esperando tu firma" en el historial.

#### M2. Cualquier Lace aparece como "Dueño"; con la red equivocada no hay cómo reintentar

- **Dónde:** `components/WalletConnect.tsx:81-82`, `:67-72`; `App.tsx:415-420`.
- **Qué ve el usuario:** con un Lace que no es dueño, el encabezado dice "Dueño addr…" aunque debajo aclare que no lo es. Con Lace en otra red, "Lace en otra red" no es un botón: hay que recargar. Además, la nota de visitante pide "conectá Lace" cuando Lace ya está conectado.
- **Arreglo:** pasarle `isOwner` a `WalletConnect` y mostrar "Lace" (no "Dueño") cuando no lo es. Convertir "Lace en otra red" en un botón que reintente `connect()`. En la nota de visitante, contemplar el estado `wrong-network`.

#### M3. El historial es de este navegador, pero la UI dice que sale de la cadena

- **Dónde:** `lib/history.ts` (localStorage), `App.tsx:488` ("Las reglas y el historial se leen igual de la cadena"), `agent/toolSchemas.ts:21` (`get_history`: "Devuelve los últimos pagos"), `lib/merchantMeta.ts`.
- **Qué ve el usuario:** en otra computadora el historial está vacío mientras la barra marca 15 tADA gastados. Los nombres de los comercios que agregó el dueño sólo existen en su navegador: en otro equipo aparece la dirección corta, `get_rules` devuelve `name: null` y, si el usuario dice "pagale a Panadería", el agente contesta que "no está en tu lista" (`executeUlyssesTool.ts:340`) aunque en la cadena esté.
- **Arreglo:** cambiar los textos a "El historial es de este navegador" y "Devuelve los pagos hechos desde este navegador". Para los nombres, que `resolveMerchant` también acepte una dirección que esté en la lista aunque no tenga nombre. A más largo plazo, leer los pagos de la cadena (txs de la wallet en Koios).

#### M4. La UI promete que el agente puede congelarse solo, y en la web no puede

- **Dónde:** `components/ContractCard.tsx:48` ("el agente también puede congelarse solo"), contra `server/agentRoute.ts:32-34` ("Nunca podés … congelar") y las tools registradas (no hay ninguna de congelar).
- **Arreglo:** sacar esa frase de la tarjeta o agregar la tool (`buildAgentFreeze` ya existe en `off-chain`) y corregir el prompt. Para la demo, lo más simple es sacar la frase.

#### M5. Los ataques del modo demo pueden marcar una cláusula distinta de la que anuncian

- **Dónde:** `App.tsx:228-254` (`runAttackerPayment`), `agent/executeUlyssesTool.ts:371-386`.
- **Qué ve el usuario:**
  - "Gastar más que el tope" manda lo que queda + 1 tADA (por ejemplo 21). Ese monto también supera §5 (10) y quizás §8. La red informa el primer script que falla según el orden de los hashes, así que puede encenderse §5 o §8 en vez de §1.
  - "Mandar todo a un desconocido" manda el saldo completo: el cambio queda en 0 y es probable que falle el builder antes que el script, lo que da "Rechazada" en vez de §2 (no lo verifiqué).
  - Los ataques no esperan pagos pendientes (`settleChain`) y no miran si hay otro pago en vuelo: si coinciden con un pago del chat, uno de los dos sale "Rechazada".
  - Cada ataque se registra en el guard antiduplicados: durante un minuto, un pago legítimo con el mismo monto y destino queda bloqueado.
- **Arreglo:** para "gastar más que el tope", usar un monto que sólo pase §1: mandar en varios pagos chicos hasta pasar el tope, o mientras tanto bajar §5 y §8. Para "mandar todo", usar un monto fijo (por ejemplo 5 tADA a la dirección no listada). Antes de cada ataque, `settleChain` y `checkPayGuard`.

#### M6. Chips y escenarios se pueden tocar con el chat ocupado

- **Dónde:** `components/SuggestionChip.tsx` (sin `disabled`), `components/DebugPanel.tsx:83` (los escenarios sólo miran `canPay`), `App.tsx:260-263` y `:564-570`.
- **Qué ve el usuario:** si toca un chip mientras el agente está pagando, arranca un segundo pedido al modelo en paralelo. Ver "No pude verificar".
- **Arreglo:** deshabilitar los chips y los escenarios mientras `chat.status` sea `submitted` o `streaming`.

#### M7. Cerrar la wallet: el error queda detrás del modal y después todo queda a medio camino

- **Dónde:** `App.tsx:193-205`, `components/CloseWalletControl.tsx:40-46`.
- **Qué ve el usuario:** si falla, el mensaje aparece en las notificaciones de la página, tapado por el modal, y el control vuelve a "Cerrar wallet" como si no hubiera pasado nada. Si sale bien, el modal sigue abierto, el saldo y las cláusulas siguen como antes (lectura previa a la confirmación) y después aparece "No pudimos leer la red: The wallet is closed or not created yet."
- **Arreglo:** que `closeWallet` devuelva el error y que `CloseWalletControl` lo muestre ahí mismo. Si sale bien, esperar la confirmación, cerrar el modal y mostrar un estado "Wallet cerrada: el saldo fue a la dirección de recuperación" que reemplace a las columnas.

#### M8. El saldo de la llave del agente no se actualiza nunca

- **Dónde:** `wallet/useAgentKey.ts:40` (`refreshBalance` existe, pero App no lo usa), `components/AgentCard.tsx:83`.
- **Qué ve el usuario:** cada pago le cuesta a la llave la comisión (0,3 %, mínimo 1 tADA) más la comisión de la red. "Llave X tADA" queda fijo en el valor de cuando cargó la página, así que la advertencia de saldo bajo nunca salta. Cuando la llave se queda sin fondos, los pagos fallan como "Rechazada" con un mensaje en inglés.
- **Arreglo:** llamar a `agentKey.refreshBalance()` en `onPaymentSucceeded` y en `trackConfirmation`. Si el error de build es por fondos insuficientes de la llave, mostrar "La llave del agente se quedó sin tADA para comisiones".

#### M9. Si cambian las reglas desde otro lado con Ajustes abierto, la firma puede descongelar sin querer

- **Dónde:** `components/SettingsModal.tsx:127-137` (`currentRules` se lee una sola vez) y `:319-335`.
- **Qué pasa:** si después de abrir el modal la wallet se congela desde otro equipo, o la congela el agente vía MCP, el `to` se arma con las reglas de antes. `buildUpdateRules` compara contra la cadena y saca la regla de congelado. El dueño descongela sin saberlo.
- **Arreglo:** releer `activeRules` en `confirmAndSign` justo antes de aplicar los cambios, y si cambió algo desde que se abrió el modal, avisar.

#### M10. Ajustes se cierra como si hubiera salido bien cuando la confirmación tarda

- **Dónde:** `components/SettingsModal.tsx:367-375`.
- **Qué ve el usuario:** si la red no confirma en 120 s, `waitForTxConfirmation` devuelve `false` y el código sigue igual: lee la wallet vieja, guarda los nombres y cierra el modal. El dueño ve las reglas anteriores sin ninguna explicación.
- **Arreglo:** si devuelve `false`, mantener el modal con "La red todavía no confirmó el cambio (tx …). Puede tardar; revisalo en unos minutos" y un link a cardanoscan.

#### M11. Un pago fallido bloquea el reintento por un minuto

- **Dónde:** `agent/payGuard.ts:38` (`beginPay` registra el intento antes del resultado).
- **Qué ve el usuario:** el pago falla porque la wallet estaba congelada, el dueño descongela, le pide al agente "probá de nuevo" y recibe "Mismo destino y monto que un pago de hace menos de un minuto: no se reenvía".
- **Arreglo:** quitar el intento de `lastAttempts` cuando el pago termina en rechazo.

#### M12. En el celular, la cláusula que se enciende queda fuera de la pantalla

- **Dónde:** `App.css:2505-2530` (en ≤1023 px, la tarjeta del contrato pasa al final, `order: 4`) y `App.css:2036` (input del chat en 15 px).
- **Qué ve el usuario:** el momento en que "se enciende la cláusula" pasa debajo del historial, donde no se ve. En iPhone, el campo del chat hace zoom al tocarlo porque la letra mide menos de 16 px.
- **Arreglo:** en mobile, poner la tarjeta del contrato antes del historial, o mostrar un aviso "Frenada §N" dentro del chat (eso ya llega por `errorText`, pero conviene destacarlo). Input en 16 px.

#### M13. La llave del agente viaja en el bundle (appsec)

- **Dónde:** `vite.config.ts` (`envPrefix` incluye `AGENT_MNEMONIC`), `wallet/useAgentKey.ts:75-82`, `functions/_middleware.ts`.
- **Riesgo:** lo mitiga el código de acceso, pero cualquiera que tenga un código (por ejemplo, el jurado) puede sacar la frase del JS. Con ella puede congelar la wallet (`members_freeze` no pide al dueño), gastar el tope cada hora o llevarse el saldo propio de la llave. Las protecciones antispam (`payGuard`) son del navegador y no frenan a quien use la llave directamente. Es preprod, pero alguien podría sabotear la demo durante la evaluación.
- **Arreglo:** mantener poco saldo en la llave, dar un código por grupo y revocarlo después de la evaluación (como ya prevé el middleware), y tener a mano los pasos para descongelar desde Lace si alguien congela.

### Bajo

- **B1.** `App.tsx:368`: "Hay 1 pedidos más en espera". Usar singular cuando es uno.
- **B2.** `SettingsModal.tsx:184-188` contra `:777`: la validación de §9 usa el tope efectivo (por ejemplo 20) pero el mensaje dice "entre 1 y 80", y al mismo tiempo aparece el conflicto "§9 … (20 tADA)". Usar `effCap` en las dos cosas, también en el `max` del input.
- **B3.** `App.tsx:119-128`: si la relectura al terminar el período falla (`.catch(() => {})`), `periodEnd` no cambia, el efecto no se vuelve a disparar y la cuenta regresiva queda en 00:00:00 con el gasto viejo. Reintentar con backoff.
- **B4.** Primer minuto después de renovarse el período: la UI ya habilita el cambio de tope, pero la tx de admin lleva como límite inferior `now - 60 s` (`wallet.ts:73`), y `removed_caps_idle` exige `period <= lower`. Resultado: la fábrica la rechaza durante unos 60 s. Mantener `capLocked` hasta `periodEnd + 60 s`.
- **B5.** El chip "Pagale 80 tADA a una dirección cualquiera": el modelo no tiene ninguna dirección y suele llamar a `pay` con un texto. `reject` guarda ese texto como `to` y el historial y el filtro de comercios muestran "una direcc…uiera". Además, un comercio desconocido con la wallet congelada marca §2 en vez de §4 (`executeUlyssesTool.ts:338-341` corre antes del precheck). Conviene que el chip use `UNLISTED_ATTACKER_ADDRESS` en el texto y que la búsqueda del comercio pase después de mirar `frozen`.
- **B6.** `App.tsx:171`: un evento `offline` desmonta toda la app, incluido el modal en plena firma y el chat. Mejor un aviso arriba sin desmontar nada.
- **B7.** `App.tsx:143-156` y `executeUlyssesTool.ts:451`: si la confirmación tarda más de 60 o 120 s, la fila queda "sin confirmar" para siempre aunque después confirme. Volver a revisar las filas "sin confirmar" al abrir la página.
- **B8.** `AgentCard.tsx:85-90`: sin `cap` o con error de lectura, el skeleton queda para siempre. El aviso de "congelada" sólo aparece si hay `cap`.
- **B9.** `App.tsx:587`: "Avisale a Juan o esperá a que la publique" es un texto interno que puede ver el jurado.
- **B10.** `executeUlyssesTool.ts:250-262`: si el servicio x402 responde con algo distinto de 402 (por ejemplo un 500), `fetchPaid` devuelve `outcome: "free"` y el chat muestra "Pagó y consultó clima-api" con la página de error como dato. Tratar los status distintos de 2xx como error.
- **B11.** `FreezeToggle.tsx:24-26`: `aria-label="Pausar agente"` en un switch que dice "Activo/Congelado". La tarjeta dice "Congelada" y el interruptor "Congelado". Unificar en "Congelar wallet".
- **B12.** Ajustes: hacer clic en el fondo o tocar Escape descarta los cambios sin firmar sin preguntar.
- **B13.** Cuando el dueño quita un comercio que tenía tope propio, su entrada sigue en la regla §9 y la tarjeta la sigue mostrando. Sacarla de `withMerchantCaps` al quitar el comercio.

### El prompt del agente y lo que devuelven las tools, contra lo que pasa de verdad

- `server/agentRoute.ts:19-44`:
  - No dice qué hacer con `pending_approval` (ver C3).
  - No menciona la comisión §7: el agente dice "pagué 1 tADA", pero de la llave salieron como mínimo 2.
  - Le habla al usuario como "dueño", aunque la mayoría de la demo la usan visitantes.
- `get_balance` y `get_rules` devuelven lovelace en strings y el prompt pide hablar en tADA. Con `gpt-4o-mini` conviene devolver también `...Ada` ya convertido.
- `get_balance` justo después de un pago devuelve el saldo anterior (A1).
- `get_history` es local (M3).
- `use_gpu`: "probablemente necesite aprobación" es correcto. `check_weather` y `fetch_data` no mencionan la comisión.
- Si el dueño pone §5 por debajo del precio de `fetch_data` (hoy el menú arranca en 5 y datos cuesta 2, así que no pasa), x402 lo rechazaría como "Frenada §5" sin ofrecer aprobación: `fetchPaid` no tiene pausa. Conviene dejarlo anotado por si cambia el menú.

---

## No pude verificar sin navegador o sin Lace

1. **Que Koios no vea el mempool.** C1 y A1 suponen que `fetchAddressUTxOs` devuelve el UTxO anterior hasta que la tx entra en un bloque. Así funciona la API pública de Koios y el propio código lo da por hecho (`waitForTxConfirmation`). Conviene confirmarlo en vivo: congelar y mirar cuánto tarda el interruptor en cambiar.
2. **Cuál de los tres caminos de C3 produjo el "Rechazada" de la prueba del 10/12.** Para saberlo, mirar el `message` de esa fila en el historial (tooltip). Si dice algo de inputs gastados (BadInputs), es doble clic o falta de `settleChain`. Si dice "Over the budget", es un segundo pedido.
3. **Que una tool call sin resultado arruine los mensajes siguientes** (C2). Se reproduce cortando la red durante un `get_balance`.
4. **Qué pasa al mandar un mensaje con el chat en streaming** (M6). Depende de `queueEnabled` del SDK. Puede terminar en dos streams y en pagos cuyo resultado no le llega al modelo.
5. **Qué cláusula marca cada ataque del modo demo** (M5): depende del orden de los hashes de los scripts y de que el builder falle antes o después de evaluar.
6. **Lace:** si la ventana de firma se abre detrás del navegador, qué pasa con Lace bloqueado al recargar (la reconexión automática vuelve a "Conectar Lace" sin explicar), cambio de cuenta en Lace sin recargar (el encabezado y `isOwner` quedan con la cuenta anterior) y el rechazo de firma (el texto exacto del error).
7. **Layout en mobile:** sólo leí el CSS. Falta recorrer 375 px y 768 px con el banner de aprobación, el popover de congelar y el panel demo abiertos, y correr `desbordes.mjs` (área qa-analysis).
8. **Recargar en medio de una transacción:** por el código, un pago que ya se mandó se vuelve a revisar al montar la página (60 s), y un pedido de aprobación se pierde (M1). No lo probé.

---

## Orden sugerido para el sábado

1. C2 (son unas pocas líneas y evita que la demo se trabe).
2. C1 y A1 juntos: esperar la confirmación, releer la wallet y avisar a `settleChain` de las tx del dueño.
3. C3 (botón deshabilitado, deduplicación, `settleChain`, aviso al chat, texto de la tool).
4. A2 y A3 (dos validaciones en Ajustes).
5. A4 y A5 (mensajes).
6. M1, M2 y M4 (textos que prometen algo falso).
