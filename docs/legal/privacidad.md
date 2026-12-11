# Política de privacidad

Última actualización: 11/12/2026

> Es orientación general, no asesoramiento legal. Antes de cualquier uso fuera del hackathon la revisa un abogado.

## Quiénes somos

Ulysses es un prototipo del Cardano DevX Hackathon 2026. Los responsables son Juan Manuel Decoud y Julián Ritondale, de Argentina. Contacto de privacidad: decoudjuanmanuel1@gmail.com.

## Qué es y qué no es

Ulysses funciona solo en la red de pruebas Cardano Preprod, con ADA de prueba sin valor. No es un servicio financiero y no custodiamos fondos. Firmás con tu propia billetera Lace: nunca vemos tus claves privadas.

## Qué datos tratamos

No hay cuentas ni formularios, y no pedimos nombre ni email. No usamos analítica ni cookies de publicidad o seguimiento.

- **Almacenamiento del navegador (localStorage), solo en tu equipo:** preferencias de apariencia, si conectaste Lace, el historial local de pagos, los nombres de comercios que mostramos y, en la demo, la frase semilla de la billetera del agente (de la red de pruebas). No lo recibimos ni lo guardamos nosotros. Lo borrás desde el navegador.
- **Cookie de la demo:** una sola, para el código de acceso (ver [Cookies](/cookies)). Guarda un hash del código, no el código, y dura 7 días.
- **Chat con el agente de la demo:** tus mensajes pasan por una función de Cloudflare Pages hacia OpenRouter, que los envía al modelo de lenguaje (por defecto, un modelo de OpenAI) para generar la respuesta. No los guardamos. No escribas datos personales ni reales en el chat.
- **Datos técnicos de conexión** (como la IP), que procesan Cloudflare y los demás proveedores para que el servicio funcione.

## Los datos de la blockchain son públicos

Las direcciones y transacciones de Cardano son públicas y permanentes: no se pueden borrar ni modificar, ni siquiera a pedido nuestro. Una dirección puede asociarse a una persona si se conoce su identidad. Tenelo en cuenta antes de usar una billetera ligada a tu identidad.

## Para qué los usamos

Para hacer funcionar el prototipo, controlar el acceso a la demo y responderte si nos escribís. La base es el uso que vos pedís del servicio y nuestro interés legítimo en que funcione y sea seguro.

## Proveedores y transferencias internacionales

- **Cloudflare** (hosting, Workers y funciones de Pages): Estados Unidos y red global.
- **OpenRouter y el proveedor del modelo** (por defecto, OpenAI): Estados Unidos.
- **Koios** (API pública de la blockchain), a través de nuestro proxy: consultas de direcciones y transacciones.
- **npm** (distribución del paquete MCP) y **GitHub** (código): Estados Unidos.

Estos países no figuran como adecuados según la normativa argentina. Los datos que les llegan son mínimos, y las transferencias se apoyan en los términos de cada proveedor y en tu uso voluntario del servicio.

## Cuánto tiempo

No guardamos datos personales propios. Lo que está en tu navegador queda hasta que lo borres; la cookie dura 7 días. Cada proveedor aplica sus propios plazos.

## Tus derechos (Ley 25.326)

Podés pedir acceso, rectificación, actualización o supresión de tus datos personales escribiendo a decoudjuanmanuel1@gmail.com. El acceso se responde en 10 días corridos y la rectificación o supresión en 5 días hábiles. Como no guardamos datos tuyos, probablemente no haya nada que entregar o borrar, y los datos de la blockchain no se pueden tocar.

La Agencia de Acceso a la Información Pública (AAIP), órgano de control de la Ley 25.326, atiende denuncias y reclamos por incumplimientos de las normas de protección de datos personales: [argentina.gob.ar/aaip](https://www.argentina.gob.ar/aaip).

## Seguridad y menores

Usamos HTTPS y la demo tiene acceso restringido. Ningún sistema es 100 % seguro. El sitio no está dirigido a menores de 18 años.

## Cambios

Si cambia algo importante, actualizamos esta página y su fecha.
