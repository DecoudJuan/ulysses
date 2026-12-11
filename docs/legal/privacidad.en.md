# Privacy policy

> The Spanish version is the reference text; this translation is provided for convenience.

Last updated: 11 December 2026

> This is general guidance, not legal advice. A lawyer reviews it before any use outside the hackathon.

## Who we are

Ulysses is a prototype built for the Cardano DevX Hackathon 2026. The controllers are Juan Manuel Decoud and Julián Ritondale, from Argentina. Privacy contact: decoudjuanmanuel1@gmail.com.

## What it is and what it is not

Ulysses runs only on the Cardano Preprod test network, with worthless test ADA. It is not a financial service and we do not hold funds. You sign with your own Lace wallet: we never see your private keys.

## What data we process

There are no accounts or forms, and we do not ask for your name or email. We do not use analytics or advertising or tracking cookies.

- **Browser storage (localStorage), only on your device:** appearance preferences, whether you connected Lace, the local payment history, the merchant names we display and, in the demo, the seed phrase of the agent's wallet (test network). We do not receive or store it. You can delete it from your browser.
- **Demo cookie:** just one, for the access code (see [Cookies](/cookies)). It stores a hash of the code, not the code itself, and lasts 7 days.
- **Chat with the demo agent:** your messages go through a Cloudflare Pages function to OpenRouter, which sends them to the language model (by default, an OpenAI model) to generate the reply. We do not store them. Do not write personal or real data in the chat.
- **Technical connection data** (such as your IP address), which Cloudflare and the other providers process so the service works.

## Blockchain data is public

Cardano addresses and transactions are public and permanent: they cannot be deleted or modified, not even at our request. An address can be linked to a person if their identity is known. Keep this in mind before using a wallet tied to your identity.

## What we use it for

To make the prototype work, control access to the demo and reply to you if you write to us. The basis is the use of the service that you request and our legitimate interest in keeping it working and secure.

## Providers and international transfers

- **Cloudflare** (hosting, Workers and Pages functions): United States and global network.
- **OpenRouter and the model provider** (by default, OpenAI): United States.
- **Koios** (public blockchain API), through our proxy: address and transaction queries.
- **npm** (distribution of the MCP package) and **GitHub** (code): United States.

These countries are not listed as adequate under Argentine regulations. The data that reaches them is minimal, and the transfers rely on each provider's terms and on your voluntary use of the service.

## How long

We do not keep any personal data of our own. What is in your browser stays until you delete it; the cookie lasts 7 days. Each provider applies its own retention periods.

## Your rights (Ley 25.326, Argentina's Personal Data Protection Law)

You can request access to, rectification, updating or deletion of your personal data by writing to decoudjuanmanuel1@gmail.com. Access requests are answered within 10 calendar days, and rectification or deletion within 5 business days. Since we do not keep data about you, there is probably nothing to hand over or delete, and blockchain data cannot be altered.

The Agencia de Acceso a la Información Pública (AAIP, Argentina's Access to Public Information Agency), the supervisory authority for Ley 25.326, handles complaints and claims about breaches of personal data protection rules: [argentina.gob.ar/aaip](https://www.argentina.gob.ar/aaip).

## Security and minors

We use HTTPS and the demo has restricted access. No system is 100% secure. The site is not directed at people under 18.

## Changes

If something important changes, we update this page and its date.
