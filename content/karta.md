---
title: Karta
description: Karta över MeshCore-noder i Värmland.
width: wide
toc: false
---

Noder i Värmland som har hörts via MQTT.
En nod syns först när den har skickat en advert med position.
Kartan uppdateras ungefär var 15:e minut.

{{< karta >}}

## Så läser du kartan

- **Nodtyper:** *Repeaters* skickar vidare meddelanden i nätet, *Room servers* är fasta anslagstavlor/chattrum, *Companions* är vanliga användarradior och *Sensorer* skickar mätdata. Läs mer i [ordlistan](../ordlista/).
- **Ålder:** Starkare färg betyder att noden hörts det senaste dygnet. Blekare prickar är äldre (senaste veckan eller månaden).
- **Grannlänkar:** Linjerna visar länkar mellan noder som hört varandra, färgkodade efter signal-brusförhållande (SNR):
  - **Grön:** bra signal (SNR ≥ 5 dB)
  - **Gul:** medelgod signal (SNR −5 till 5 dB)
  - **Röd:** svag signal (SNR < −5 dB)

{{% details title="Varför syns inte min nod på kartan?" closed="true" %}}
Tre saker krävs för att en nod ska dyka upp här:

1. Noden måste skicka en **advert** med delad position.
2. En **MQTT-observer** måste höra din advert (direkt eller via repeatrar).
3. Kartan uppdateras ungefär var 15:e minut och visar noder inom Värmlandsområdet.
{{% /details %}}

## Fler kartor

{{< cards >}}
  {{< card link="https://meshat.se" title="meshat.se" icon="map" subtitle="Svensk karta med data från MQTT." >}}
  {{< card link="https://map.meshcore.io" title="map.meshcore.io" icon="globe-alt" subtitle="MeshCores officiella karta." >}}
{{< /cards >}}
