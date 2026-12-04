---
title: Värmland Mesh
layout: hextra-home
---

{{< hextra/hero-badge link="https://discord.com/invite/gchSzHkPGG" >}}
  Gå med på Discord
{{< /hextra/hero-badge >}}

<div class="hx:mt-6 hx:mb-6">
{{< hextra/hero-headline >}}
  Ett eget radionät&nbsp;<br class="hx:sm:block hx:hidden" />för Värmland
{{< /hextra/hero-headline >}}
</div>

<div class="hx:mb-12">
{{< hextra/hero-subtitle >}}
  Skicka textmeddelanden över radio med MeshCore.&nbsp;<br class="hx:sm:block hx:hidden" />Det fungerar utan mobilnät och utan internet.
{{< /hextra/hero-subtitle >}}
</div>

<div class="hx:mb-12">
{{< hextra/hero-button text="Kom igång" link="kom-igang" >}}
</div>

{{< hextra/feature-grid >}}
  {{< hextra/feature-card
    title="Kom igång"
    icon="light-bulb"
    link="kom-igang"
    subtitle="Köp en radio, installera appen och skicka ditt första meddelande."
  >}}
  {{< hextra/feature-card
    title="Sätt upp en repeater"
    icon="status-online"
    link="repeater"
    subtitle="En repeater på en hög plats gör nätet större för alla."
  >}}
  {{< hextra/feature-card
    title="Karta"
    icon="map"
    link="karta"
    subtitle="Se vilka noder som finns i Värmland."
  >}}
{{< /hextra/feature-grid >}}

<div class="content hx:w-full hx:mt-12">

## Om Meshcore nätet

Värmland Mesh är en grupp privatpersoner som bygger ett MeshCore-nät i Värmland.
Nätet består av repeatrar som skickar vidare meddelanden till andra repeatrar den når.
MeshCore använder LoRa-radio på 868 MHz, det medför att signalerna kan nå långt men begränsas av att repeatern behöver i princip fri sikt till nästa repeater.
Därav behöver repeatrar sitta högt upp för att nå långt. 
Nätet är öppet för alla och kostar inget att använda.

## Meshtastic
Vi valde att gå över från Meshtastic till Meshcore efter en träff våren 2026 på grund av problem med störningar från elmätare i Karlstad.
Meshtastic använder också LoRa men på 869.525MHz som är precis där störningen fanns. Meshcore är lite högre i frekvens på 869.618MHz vilket gjorde att det är utanför frekvensen som elmätarna kommunicerar på.
En annan skilland är att Meshtastic är mer gjort för att vara ad hoc, vilket funkar bra om man är en grupp användare på vandring i fjällen till exempel.
Meshcore däremot är mer tänkt till att byggas upp som en infrastruktur där repeatrarna är ryggraden, vilket passar mer i hur vi tänkt att meshnätet ska fungera i Värmland. 
Vill man använda Meshtastic så rekommenderar vi att köra förinställning `European Union 868MHz (Narrow)` vilket arbetar på 869.44165MHz och på så vis inte påverkas av elmätare och kolliderar inte med Meshcore.

## Radioinställningar

Alla noder i Värmland behöver använda samma inställningar.
I appen väljer du förvalet **{{< radio "preset" >}}**.

| Inställning | Värde |
|---|---|
| Frekvens | {{< radio "frequency" >}} MHz |
| Bandbredd | {{< radio "bandwidth" >}} kHz |
| Spreading factor (SF) | {{< radio "sf" >}} |
| Coding rate (CR) | {{< radio "cr" >}} |

## Kanaler

| Kanal | Används till | Rekommenderad region |
|---|---|---|
| Public | Den öppna kanalen. Alla MeshCore-användare ser den. | se |
| `{{< radio "channel" >}}` | Kanal för oss i Värmland. | se17 |
| #test | För att skicka testmeddelanden. | se17 |
| #bot | För att skriva och få svar från bottar. | se17 |

## Namn på noder

Repeatrar ska ha namn efter formatet `SE[kommunkod]-[Plats]`, till exempel `SE1780-Drottninggatan`. eller `SE-[iatakod]-[Plats]`, till exempel `SE-KSD-Drottninggatan`
Se [Sätt upp en repeater](repeater/#namn-och-position) för alla kommunkoder.

## Gå med

Frågor, hjälp och planering sker på [Discord]({{< radio "discord" >}}).
Alla är välkomna, även om du bara är nyfiken.

</div>
