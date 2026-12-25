---
title: Kom igång
description: Från ny radio till första meddelandet i Värmland Mesh.
---

Den här guiden tar dig från en ny radio till ditt första meddelande.
Det tar ungefär 30 minuter.
Okänt ord? Se [ordlistan](../ordlista/).

{{% steps %}}

### Köp en radio

Köp en radio för **868 MHz**.
Versioner för 915 MHz fungerar inte i Sverige.
Versioner för 433 MHz har begränsningar i Sverige så det rekommenderas inte och kommer inte funka att flasha för 868MHz.

Vanliga val (ca 350–1 500 kr beroende på skal, batteri och GPS):

- **Enklast att börja med (färdig i skal):** *Seeed T1000-E* — liten, vattentålig, inbyggt batteri, antenn och GPS. Ingen montering behövs.
- **Billigast att testa med:** *Heltec V3 eller V4* eller *XIAO ESP32-S3 & Wio-SX1262 Kit* — kompakta och prisvärda, kräver oftast separat skal och batteri (ESP32 drar mer ström än nRF52).
- **Strömsnål:** *Heltec T114* (liten, skärm), *XIAO nRF52840 & Wio-SX1262 Kit* (mycket kompakt, bra för solcell/repeater) eller *RAK4631 (WisBlock)* (modulär, bra för solcell/repeater).
- **Fristående utan telefon:** *LilyGO T-Deck* — har skärm och tangentbord.

Att tänka på vid köp:

- Kontrollera att radion är för **868 MHz (EU868)**.
- Kolla om **skal, batteri och antenn** ingår eller behöver köpas till.
- Se vilken **antennkontakt** kortet har (**SMA** eller **IPEX/U.FL**) om du vill byta antenn.
- Radiorna finns hos svenska och europeiska elektronik- och radiobutiker, eller direkt från tillverkarna.

> [!WARNING] Viktigt
> Skruva på antennen innan radion får ström.
> En radio som sänder utan antenn kan gå sönder.

### Installera firmware

Följ guiden [Flasha firmware](../flasha/) och välj **Companion (BLE)**.

### Installera appen

Installera MeshCore-appen:
[Android (Google Play)](https://play.google.com/store/apps/details?id=com.liamcottle.meshcore.android)
eller [iPhone (App Store)](https://apps.apple.com/se/app/meshcore/id6742354151).
Anslut till radion via Bluetooth.

### Ställ in radion

Välj förvalet **{{< radio "preset" >}}** i appen.
Kontrollera att värdena stämmer:

| Inställning | Värde |
|---|---|
| Frekvens | {{< radio "frequency" >}} MHz |
| Bandbredd | {{< radio "bandwidth" >}} kHz |
| SF | {{< radio "sf" >}} |
| CR | {{< radio "cr" >}} |

Alla radior måste ha exakt samma värden annars hör de inte varandra (förutom CR värdet men 8 är rekommenderat).

### Sätt ett namn och skicka en advert

Ge din nod ett namn i appen.
Skicka sedan en **advert**.
Då ser andra noder i närheten att du finns.

- **Zero-hop advert:** når bara noder som hör din radio direkt.
- **Flood advert:** skickas vidare av repeatrar i nätet. Använd den sparsamt så bandet inte blir fullt.

### Skicka ditt första meddelande

Gå med i kanalen `{{< radio "channel" >}}`:

1. Öppna fliken **Channels** i appen.
2. Tryck på **+**.
3. Välj **Join a hashtag channel**.
4. Skriv `{{< radio "channel" >}}` och spara.

Det är rekommenderat att använda regioner på kanalerna för att inte meddelanden ska skickas iväg långt utanför Sverige och ta onödig plats på bandet.
Till exempel kan man välja **se** på Public kanalen för att meddelanden inte ska gå till Norge och vidare till Danmark vilket det kan göra ibland.

5. Tryck på de tre punkterna när man är inne i #varmland kanalen.
6. Tryck på **Ange regionbegränsning**.
7. Tryck på **+**.
8. Skriv in **se17**.
9. Välj **se17**


Skriv hej i kanalen. Du kan också skriva i kanalen **Public**.
Får du inget svar? Fråga på [Discord]({{< radio "discord" >}}).

{{% /steps %}}

## Så använder du nätet

### Direktmeddelanden, kanaler och Room servers

- **Direktmeddelanden (DM):** går mellan två kontakter och får en kvittens när de kommit fram. Har ett DM slutat nå fram efter att någon flyttat sin nod kan du välja **Reset path** på kontakten i appen så letar radion en ny väg.
- **Kanaler (`Public`, `{{< radio "channel" >}}`, `#test`, `#bot`):** gruppchattar utan leveranskvittens. I `#bot` kan du skicka `Ping` för att testa och få svar om en bot finns inom räckvidd.
- **Room servers:** fasta noder som fungerar som en gemensam anslagstavla eller chattrum där meddelanden sparas så att andra kan läsa dem senare.

### Kryptering och integritet

- **Direktmeddelanden** är krypterade mellan avsändare och mottagare.
- **`Public` och hashtag-kanaler** (till exempel `{{< radio "channel" >}}`) ska ses som öppna — nyckeln härleds ur kanalnamnet så vem som helst kan gå med och läsa.
- **Position:** väljer du att skicka GPS-position i din advert syns den publikt på kartor via MQTT. Vill du inte visa exakt var du bor kan du lämna positionen av eller flytta den några hundra meter.
- **Säkerhetskopiera din nyckel:** exportera och spara din privata nyckel i appen. Behöver du någon gång byta radio, byta telefon eller radera minnet med *Erase Flash* kan du då få tillbaka samma identitet.

## Få bättre räckvidd

- **Högre är bättre.** En radio i ett fönster på övervåningen når mycket längre än en i fickan.
- **Antennen ska stå rakt upp.**
- **Byt antenn.** Antennen som följer med kan ofta vara dålig.
  En bra antenn för 868 MHz gör oftast mer nytta än en dyrare radio.
  Kontrollera att den är gjord för 868 MHz. Helst med en NanoVNA.
- **Metall, betong och skog dämpar signalen.**

Ungefär hur långt det når:

| Mellan | Räckvidd |
|---|---|
| Två radior i handen, i stan | några hundra meter till ett par km |
| Din radio och en repeater på hög plats | ofta 10 km eller mer |
| Två höga platser med fri sikt | 50 km eller mer |

## Vanliga frågor

{{% details title="Jag ser inga andra noder" closed="true" %}}
Kontrollera radioinställningarna.
Ett fel värde räcker för att du inte hör någon.
Det kan också vara för långt till närmaste repeater.
Se [kartan](../karta/) för var repeatrarna finns.
Andra noder skickar inte advert så ofta, så ha din nod påslagen i 24h för att lyckas höra andras advert.
{{% /details %}}

{{% details title="Behöver jag en licens?" closed="true" %}}
Nej. 868 MHz är ett licensfritt band i Sverige.
Det finns gränser för sändningstid (duty cycle).
Använd de inställningar som står här så håller du dig inom gränserna.
{{% /details %}}

{{% details title="Hur gör jag nätet bättre?" closed="true" %}}
Sätt upp en repeater på en hög plats.
Se [Sätt upp en repeater](../repeater/).
{{% /details %}}

{{% details title="Appen hittar inte radion" closed="true" %}}
- Kontrollera att du har flashat **Companion (BLE)**.
  Repeater-firmware går inte att ansluta till via Bluetooth.
- PIN-koden är oftast `123456` eller `0000`.
  Har radion en skärm visas koden där.
- Har du anslutit förut? Ta bort radion i telefonens Bluetooth-inställningar.
  Anslut sedan igen från appen.
- Heltec V3: den inbyggda Bluetooth-antennen når bara någon meter.
  Ha telefonen nära radion.
{{% /details %}}

{{% details title="Flashningen fungerar inte" closed="true" %}}
Se [Om något går fel](../flasha/#om-något-går-fel) i guiden för flashning.
{{% /details %}}

{{% details title="Hur vet jag att mitt meddelande kom fram?" closed="true" %}}
I en kanal får du ingen bekräftelse.
Ett direktmeddelande till en kontakt får en kvittens när det har kommit fram.
Kommer det inte fram försöker radion igen, upp till 3 gånger.
{{% /details %}}
