// Import classical piano MIDI files from Bernd Krueger's Classical Piano MIDI Page
// (http://www.piano-midi.de, licensed under CC BY-SA 3.0 Germany) into
// public/music/classics/, generating packages/score/src/catalogue/classics.json and
// public/music/classics/LICENSES.tsv.
//
// Usage: node --import tsx art/music/classics.ts <path to ClassicalPianoMIDI-dataset>
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { parseMidi } from '@openpiano/score'

const AUTHOR = 'Bernd Krueger'
const LICENSE = 'CC BY-SA 3.0 DE'
const LICENSE_URL = 'https://creativecommons.org/licenses/by-sa/3.0/de/deed.en'

const COMPOSER_PAGE: Record<string, string> = {
  'Isaac Albéniz': 'http://www.piano-midi.de/albeniz.htm',
  'Johann Sebastian Bach': 'http://www.piano-midi.de/bach.htm',
  'Mily Balakirev': 'http://www.piano-midi.de/balak.htm',
  'Ludwig van Beethoven': 'http://www.piano-midi.de/beeth.htm',
  'Alexander Borodin': 'http://www.piano-midi.de/borodin.htm',
  'Johannes Brahms': 'http://www.piano-midi.de/brahms.htm',
  'Friedrich Burgmüller': 'http://www.piano-midi.de/burgm.htm',
  'Frédéric Chopin': 'http://www.piano-midi.de/chopin.htm',
  'Muzio Clementi': 'http://www.piano-midi.de/clementi.htm',
  'Claude Debussy': 'http://www.piano-midi.de/debuss.htm',
  'Leopold Godowsky': 'http://www.piano-midi.de/godowsky.htm',
  'Enrique Granados': 'http://www.piano-midi.de/grana.htm',
  'Edvard Grieg': 'http://www.piano-midi.de/grieg.htm',
  'Joseph Haydn': 'http://www.piano-midi.de/haydn.htm',
  'Franz Liszt': 'http://www.piano-midi.de/liszt.htm',
  'Felix Mendelssohn': 'http://www.piano-midi.de/mendelssohn.htm',
  'Moritz Moszkowski': 'http://www.piano-midi.de/moszkowski.htm',
  'Wolfgang Amadeus Mozart': 'http://www.piano-midi.de/mozart.htm',
  'Modest Mussorgsky': 'http://www.piano-midi.de/muss.htm',
  'Sergei Rachmaninoff': 'http://www.piano-midi.de/rach.htm',
  'Maurice Ravel': 'http://www.piano-midi.de/ravel.htm',
  'Franz Schubert': 'http://www.piano-midi.de/schub.htm',
  'Robert Schumann': 'http://www.piano-midi.de/schum.htm',
  'Christian Sinding': 'http://www.piano-midi.de/sinding.htm',
  'Pyotr Ilyich Tchaikovsky': 'http://www.piano-midi.de/tschai.htm',
}

// Each entry maps a relative MIDI path under <sourceDir>/midis/ to its
// canonical display title, grouped in alphabetical order by composer surname.
const catalogue = `
# Isaac Albéniz
Albeniz/alb_esp1.mid España, Op. 165 No. 1: Prélude
Albeniz/alb_esp2.mid España, Op. 165 No. 2: Tango in D major
Albeniz/alb_esp3.mid España, Op. 165 No. 3: Malagueña
Albeniz/alb_esp4.mid España, Op. 165 No. 4: Serenata
Albeniz/alb_esp5.mid España, Op. 165 No. 5: Capricho catalán
Albeniz/alb_esp6.mid España, Op. 165 No. 6: Zortzico
Albeniz/alb_se1.mid Suite española, Op. 47 No. 1: Granada
Albeniz/alb_se2.mid Suite española, Op. 47 No. 2: Cataluña
Albeniz/alb_se3.mid Suite española, Op. 47 No. 3: Sevilla
Albeniz/alb_se4.mid Suite española, Op. 47 No. 4: Cádiz
Albeniz/alb_se5.mid Suite española, Op. 47 No. 5: Asturias (Leyenda)
Albeniz/alb_se6.mid Suite española, Op. 47 No. 6: Aragón
Albeniz/alb_se7.mid Suite española, Op. 47 No. 7: Castilla
Albeniz/alb_se8.mid Suite española, Op. 47 No. 8: Cuba

# Johann Sebastian Bach
Bach/bach_846.mid Prelude and Fugue in C major, WTC Book 1 No. 1, BWV 846
Bach/bach_847.mid Prelude and Fugue in C minor, WTC Book 1 No. 2, BWV 847
Bach/bach_850.mid Prelude and Fugue in D major, WTC Book 1 No. 5, BWV 850

# Mily Balakirev
Balakirev/islamei.mid Islamey (Oriental Fantasy), Op. 18

# Ludwig van Beethoven
Beethoven/beethoven_opus10_1.mid Sonata No. 5 in C minor, Op. 10 No. 1: I. Allegro molto e con brio
Beethoven/beethoven_opus10_2.mid Sonata No. 5 in C minor, Op. 10 No. 1: II. Adagio molto
Beethoven/beethoven_opus10_3.mid Sonata No. 5 in C minor, Op. 10 No. 1: III. Finale (Prestissimo)
Beethoven/pathetique_1.mid Pathétique Sonata, Op. 13: I. Grave, Allegro di molto e con brio
Beethoven/pathetique_2.mid Pathétique Sonata, Op. 13: II. Adagio cantabile
Beethoven/pathetique_3.mid Pathétique Sonata, Op. 13: III. Rondo, Allegro
Beethoven/beethoven_opus22_1.mid Sonata No. 11 in B-flat major, Op. 22: I. Allegro con brio
Beethoven/beethoven_opus22_2.mid Sonata No. 11 in B-flat major, Op. 22: II. Adagio con molta espressione
Beethoven/beethoven_opus22_3.mid Sonata No. 11 in B-flat major, Op. 22: III. Menuetto
Beethoven/beethoven_opus22_4.mid Sonata No. 11 in B-flat major, Op. 22: IV. Rondo (Allegretto)
Beethoven/mond_1.mid Moonlight Sonata, Op. 27 No. 2: I. Adagio sostenuto
Beethoven/mond_2.mid Moonlight Sonata, Op. 27 No. 2: II. Allegretto
Beethoven/mond_3.mid Moonlight Sonata, Op. 27 No. 2: III. Presto agitato
Beethoven/waldstein_1.mid Waldstein Sonata, Op. 53: I. Allegro con brio
Beethoven/waldstein_2.mid Waldstein Sonata, Op. 53: II. Introduzione (Adagio molto)
Beethoven/waldstein_3.mid Waldstein Sonata, Op. 53: III. Rondo (Allegretto moderato)
Beethoven/appass_1.mid Appassionata Sonata, Op. 57: I. Allegro assai
Beethoven/appass_2.mid Appassionata Sonata, Op. 57: II. Andante con moto
Beethoven/appass_3.mid Appassionata Sonata, Op. 57: III. Allegro ma non troppo
Beethoven/beethoven_les_adieux_1.mid Sonata No. 26 (Les Adieux), Op. 81a: I. Das Lebewohl
Beethoven/beethoven_les_adieux_2.mid Sonata No. 26 (Les Adieux), Op. 81a: II. Abwesenheit
Beethoven/beethoven_les_adieux_3.mid Sonata No. 26 (Les Adieux), Op. 81a: III. Das Wiedersehen
Beethoven/elise.mid Für Elise
Beethoven/beethoven_opus90_1.mid Sonata No. 27 in E minor, Op. 90: I. Mit Lebhaftigkeit
Beethoven/beethoven_opus90_2.mid Sonata No. 27 in E minor, Op. 90: II. Nicht zu geschwind
Beethoven/beethoven_hammerklavier_1.mid Hammerklavier Sonata, Op. 106: I. Allegro
Beethoven/beethoven_hammerklavier_2.mid Hammerklavier Sonata, Op. 106: II. Scherzo (Assai vivace)
Beethoven/beethoven_hammerklavier_3.mid Hammerklavier Sonata, Op. 106: III. Adagio sostenuto
Beethoven/beethoven_hammerklavier_4.mid Hammerklavier Sonata, Op. 106: IV. Largo, Allegro risoluto

# Alexander Borodin
Borodin/bor_ps1.mid Petite Suite: I. Au couvent (In the Monastery)
Borodin/bor_ps2.mid Petite Suite: II. Intermezzo
Borodin/bor_ps3.mid Petite Suite: III. Mazurka (Allegro)
Borodin/bor_ps4.mid Petite Suite: IV. Mazurka (Allegretto)
Borodin/bor_ps5.mid Petite Suite: V. Rêverie
Borodin/bor_ps6.mid Petite Suite: VI. Serenade
Borodin/bor_ps7.mid Petite Suite: VII. Nocturne

# Johannes Brahms
Brahms/brahms_opus1_1.mid Sonata No. 1 in C major, Op. 1: I. Allegro
Brahms/brahms_opus1_2.mid Sonata No. 1 in C major, Op. 1: II. Andante
Brahms/brahms_opus1_3.mid Sonata No. 1 in C major, Op. 1: III. Scherzo (Allegro molto e con fuoco)
Brahms/brahms_opus1_4.mid Sonata No. 1 in C major, Op. 1: IV. Finale (Allegro con fuoco)
Brahms/br_im2.mid Fantasias, Op. 116 No. 2: Intermezzo in A minor
Brahms/br_im5.mid Fantasias, Op. 116 No. 5: Intermezzo in E minor
Brahms/br_im6.mid Fantasias, Op. 116 No. 6: Intermezzo in E major
Brahms/brahms_opus117_1.mid Intermezzo in E-flat major, Op. 117 No. 1
Brahms/brahms_opus117_2.mid Intermezzo in B-flat minor, Op. 117 No. 2
Brahms/br_rhap.mid Rhapsody in E-flat major, Op. 119 No. 4

# Friedrich Burgmüller
Burgmueller/burg_perlen.mid Études, Op. 109 No. 2: Les perles (The Pearls)
Burgmueller/burg_quelle.mid Études, Op. 109 No. 5: La source (The Fountain)
Burgmueller/burg_agitato.mid Études, Op. 109 No. 8: Agitato
Burgmueller/burg_geschwindigkeit.mid Études, Op. 109 No. 10: Vélocité (Velocity)
Burgmueller/burg_erwachen.mid Études, Op. 109 No. 12: Le réveil dans les bois
Burgmueller/burg_gewitter.mid Études, Op. 109 No. 13: L'orage (The Storm)
Burgmueller/burg_sylphen.mid Études, Op. 109 No. 15: Les sylphes (The Sylphs)
Burgmueller/burg_trennung.mid Études, Op. 109 No. 16: Séparation
Burgmueller/burg_spinnerlied.mid Études, Op. 109 No. 18: La fileuse (Spinning Song)

# Frédéric Chopin
Chopin/chpn_op7_1.mid Mazurka in B-flat major, Op. 7 No. 1
Chopin/chpn_op7_2.mid Mazurka in A minor, Op. 7 No. 2
Chopin/chpn_op10_e01.mid Étude in C major, Op. 10 No. 1 (Waterfall)
Chopin/chpn_op10_e05.mid Étude in G-flat major, Op. 10 No. 5 (Black Key)
Chopin/chpn_op10_e12.mid Étude in C minor, Op. 10 No. 12 (Revolutionary)
Chopin/chp_op18.mid Grande Valse Brillante in E-flat major, Op. 18
Chopin/chpn_op23.mid Ballade No. 1 in G minor, Op. 23
Chopin/chpn_op25_e1.mid Étude in A-flat major, Op. 25 No. 1 (Aeolian Harp)
Chopin/chpn_op25_e2.mid Étude in F minor, Op. 25 No. 2 (The Bees)
Chopin/chpn_op25_e3.mid Étude in F major, Op. 25 No. 3 (The Horseman)
Chopin/chpn_op25_e4.mid Étude in A minor, Op. 25 No. 4 (Paganini)
Chopin/chpn_op25_e11.mid Étude in A minor, Op. 25 No. 11 (Winter Wind)
Chopin/chpn_op25_e12.mid Étude in C minor, Op. 25 No. 12 (Ocean)
Chopin/chpn_op27_1.mid Nocturne in C-sharp minor, Op. 27 No. 1
Chopin/chpn_op27_2.mid Nocturne in D-flat major, Op. 27 No. 2
Chopin/chpn-p1.mid Prelude in C major, Op. 28 No. 1
Chopin/chpn-p2.mid Prelude in A minor, Op. 28 No. 2
Chopin/chpn-p3.mid Prelude in G major, Op. 28 No. 3
Chopin/chpn-p4.mid Prelude in E minor, Op. 28 No. 4
Chopin/chpn-p5.mid Prelude in D major, Op. 28 No. 5
Chopin/chpn-p6.mid Prelude in B minor, Op. 28 No. 6
Chopin/chpn-p7.mid Prelude in A major, Op. 28 No. 7
Chopin/chpn-p8.mid Prelude in F-sharp minor, Op. 28 No. 8
Chopin/chpn-p9.mid Prelude in E major, Op. 28 No. 9
Chopin/chpn-p10.mid Prelude in C-sharp minor, Op. 28 No. 10
Chopin/chpn-p11.mid Prelude in B major, Op. 28 No. 11
Chopin/chpn-p12.mid Prelude in G-sharp minor, Op. 28 No. 12
Chopin/chpn-p13.mid Prelude in F-sharp major, Op. 28 No. 13
Chopin/chpn-p14.mid Prelude in E-flat minor, Op. 28 No. 14
Chopin/chpn-p15.mid Prelude in D-flat major, Op. 28 No. 15 (Raindrop)
Chopin/chpn-p16.mid Prelude in B-flat minor, Op. 28 No. 16
Chopin/chpn-p17.mid Prelude in A-flat major, Op. 28 No. 17
Chopin/chpn-p18.mid Prelude in F minor, Op. 28 No. 18
Chopin/chpn-p19.mid Prelude in E-flat major, Op. 28 No. 19
Chopin/chpn-p20.mid Prelude in C minor, Op. 28 No. 20
Chopin/chpn-p21.mid Prelude in B-flat major, Op. 28 No. 21
Chopin/chpn-p22.mid Prelude in G minor, Op. 28 No. 22
Chopin/chpn-p23.mid Prelude in F major, Op. 28 No. 23
Chopin/chpn-p24.mid Prelude in D minor, Op. 28 No. 24
Chopin/chp_op31.mid Scherzo No. 2 in B-flat minor, Op. 31
Chopin/chpn_op33_2.mid Mazurka in D major, Op. 33 No. 2
Chopin/chpn_op33_4.mid Mazurka in B minor, Op. 33 No. 4
Chopin/chpn_op35_1.mid Sonata No. 2 in B-flat minor, Op. 35: I. Grave, Doppio movimento
Chopin/chpn_op35_2.mid Sonata No. 2 in B-flat minor, Op. 35: II. Scherzo
Chopin/chpn_op35_3.mid Sonata No. 2 in B-flat minor, Op. 35: III. Marche funèbre
Chopin/chpn_op35_4.mid Sonata No. 2 in B-flat minor, Op. 35: IV. Finale (Presto)
Chopin/chpn_op53.mid Polonaise in A-flat major, Op. 53 (Heroic)
Chopin/chpn_op66.mid Fantaisie-Impromptu in C-sharp minor, Op. 66

# Muzio Clementi
Clementi/clementi_opus36_1_1.mid Sonatina in C major, Op. 36 No. 1: I. Allegro
Clementi/clementi_opus36_1_2.mid Sonatina in C major, Op. 36 No. 1: II. Andante
Clementi/clementi_opus36_1_3.mid Sonatina in C major, Op. 36 No. 1: III. Vivace
Clementi/clementi_opus36_2_1.mid Sonatina in G major, Op. 36 No. 2: I. Allegretto
Clementi/clementi_opus36_2_2.mid Sonatina in G major, Op. 36 No. 2: II. Allegretto
Clementi/clementi_opus36_2_3.mid Sonatina in G major, Op. 36 No. 2: III. Allegro
Clementi/clementi_opus36_3_1.mid Sonatina in C major, Op. 36 No. 3: I. Spiritoso
Clementi/clementi_opus36_3_2.mid Sonatina in C major, Op. 36 No. 3: II. Un poco adagio
Clementi/clementi_opus36_3_3.mid Sonatina in C major, Op. 36 No. 3: III. Allegro
Clementi/clementi_opus36_4_1.mid Sonatina in F major, Op. 36 No. 4: I. Con spirito
Clementi/clementi_opus36_4_2.mid Sonatina in F major, Op. 36 No. 4: II. Andante con espressione
Clementi/clementi_opus36_4_3.mid Sonatina in F major, Op. 36 No. 4: III. Rondo (Allegro vivace)
Clementi/clementi_opus36_5_1.mid Sonatina in G major, Op. 36 No. 5: I. Presto
Clementi/clementi_opus36_5_2.mid Sonatina in G major, Op. 36 No. 5: II. Air suisse (Allegro moderato)
Clementi/clementi_opus36_5_3.mid Sonatina in G major, Op. 36 No. 5: III. Rondo (Allegro di molto)
Clementi/clementi_opus36_6_1.mid Sonatina in D major, Op. 36 No. 6: I. Allegro con spirito
Clementi/clementi_opus36_6_2.mid Sonatina in D major, Op. 36 No. 6: II. Rondo (Allegretto spiritoso)

# Claude Debussy
Debussy/deb_prel.mid Suite bergamasque: I. Prélude
Debussy/deb_menu.mid Suite bergamasque: II. Menuet
Debussy/deb_clai.mid Clair de lune
Debussy/deb_pass.mid Suite bergamasque: IV. Passepied
Debussy/debussy_cc_1.mid Children's Corner: Doctor Gradus ad Parnassum
Debussy/debussy_cc_2.mid Children's Corner: Jimbo's Lullaby
Debussy/debussy_cc_3.mid Children's Corner: Serenade for the Doll
Debussy/debussy_cc_4.mid Children's Corner: The Snow Is Dancing
Debussy/debussy_cc_5.mid Children's Corner: The Little Shepherd
Debussy/debussy_cc_6.mid Children's Corner: Golliwogg's Cakewalk

# Leopold Godowsky
Godowsky/god_chpn_op10_e01.mid Study on Chopin's Étude in C major, Op. 10 No. 1
Godowsky/god_alb_esp2.mid Concert Transcription of Albéniz's Tango, Op. 165 No. 2

# Enrique Granados
Granados/gra_esp_2.mid Spanish Dance No. 2 (Oriental)
Granados/gra_esp_3.mid Spanish Dance No. 3 (Fandango)
Granados/gra_esp_4.mid Spanish Dance No. 4 (Villanesca)

# Edvard Grieg
Grieg/grieg_walzer.mid Lyric Pieces, Op. 12 No. 2: Waltz
Grieg/grieg_waechter.mid Lyric Pieces, Op. 12 No. 3: Watchman's Song
Grieg/grieg_elfentanz.mid Lyric Pieces, Op. 12 No. 4: Elfin Dance
Grieg/grieg_berceuse.mid Lyric Pieces, Op. 38 No. 1: Berceuse
Grieg/grieg_halling.mid Lyric Pieces, Op. 38 No. 4: Halling
Grieg/grieg_butterfly.mid Lyric Pieces, Op. 43 No. 1: Butterfly
Grieg/grieg_wanderer.mid Lyric Pieces, Op. 43 No. 2: Solitary Traveller
Grieg/grieg_voeglein.mid Lyric Pieces, Op. 43 No. 4: Little Bird
Grieg/grieg_spring.mid Lyric Pieces, Op. 43 No. 6: To Spring
Grieg/grieg_album.mid Lyric Pieces, Op. 47 No. 2: Album Leaf
Grieg/grieg_march.mid Lyric Pieces, Op. 54 No. 2: Norwegian March
Grieg/grieg_zwerge.mid Lyric Pieces, Op. 54 No. 3: March of the Dwarfs
Grieg/grieg_brooklet.mid Lyric Pieces, Op. 62 No. 4: Brooklet
Grieg/grieg_wedding.mid Lyric Pieces, Op. 65 No. 6: Wedding Day at Troldhaugen
Grieg/grieg_once_upon_a_time.mid Lyric Pieces, Op. 71 No. 1: Once Upon a Time
Grieg/grieg_kobold.mid Lyric Pieces, Op. 71 No. 3: Puck

# Joseph Haydn
Haydn/haydn_7_1.mid Sonata in C major, Hob. XVI:7: I. Allegro moderato
Haydn/haydn_7_2.mid Sonata in C major, Hob. XVI:7: II. Menuet
Haydn/haydn_7_3.mid Sonata in C major, Hob. XVI:7: III. Finale (Allegro)
Haydn/haydn_8_1.mid Sonata in G major, Hob. XVI:8: I. Allegro
Haydn/haydn_8_2.mid Sonata in G major, Hob. XVI:8: II. Menuet
Haydn/haydn_8_3.mid Sonata in G major, Hob. XVI:8: III. Andante
Haydn/haydn_8_4.mid Sonata in G major, Hob. XVI:8: IV. Allegro
Haydn/haydn_9_1.mid Sonata in F major, Hob. XVI:9: I. Allegro
Haydn/haydn_9_2.mid Sonata in F major, Hob. XVI:9: II. Menuet
Haydn/haydn_9_3.mid Sonata in F major, Hob. XVI:9: III. Scherzo (Allegro)
Haydn/haydn_33_1.mid Sonata in D major, Hob. XVI:33: I. Allegro
Haydn/haydn_33_2.mid Sonata in D major, Hob. XVI:33: II. Adagio
Haydn/haydn_33_3.mid Sonata in D major, Hob. XVI:33: III. Tempo di Menuet
Haydn/haydn_35_1.mid Sonata in C major, Hob. XVI:35: I. Allegro con brio
Haydn/haydn_35_2.mid Sonata in C major, Hob. XVI:35: II. Adagio
Haydn/haydn_35_3.mid Sonata in C major, Hob. XVI:35: III. Finale (Allegro)
Haydn/hay_40_1.mid Sonata in G major, Hob. XVI:40: I. Allegretto e innocente
Haydn/hay_40_2.mid Sonata in G major, Hob. XVI:40: II. Presto
Haydn/haydn_43_1.mid Sonata in A-flat major, Hob. XVI:43: I. Moderato
Haydn/haydn_43_2.mid Sonata in A-flat major, Hob. XVI:43: II. Menuetto
Haydn/haydn_43_3.mid Sonata in A-flat major, Hob. XVI:43: III. Rondo (Presto)

# Franz Liszt
Liszt/liz_donjuan.mid Réminiscences de Don Juan, S. 418
Liszt/liz_liebestraum.mid Liebestraum No. 3
Liszt/liz_et1.mid Grandes Études de Paganini: No. 1 (Tremolo)
Liszt/liz_et2.mid Grandes Études de Paganini: No. 2 (Andantino capriccioso)
Liszt/liz_et3.mid La Campanella
Liszt/liz_et4.mid Grandes Études de Paganini: No. 4 (Arpeggio)
Liszt/liz_et5.mid Grandes Études de Paganini: No. 5 (La Chasse)
Liszt/liz_et6.mid Grandes Études de Paganini: No. 6 (Theme and Variations)
Liszt/liz_et_trans4.mid Transcendental Étude No. 4 (Mazeppa)
Liszt/liz_et_trans5.mid Transcendental Étude No. 5 (Feux follets)
Liszt/liz_et_trans8.mid Transcendental Étude No. 8 (Wilde Jagd)
Liszt/liz_rhap02.mid Hungarian Rhapsody No. 2 in C-sharp minor
Liszt/liz_rhap09.mid Hungarian Rhapsody No. 9 (Carnival in Pest)
Liszt/liz_rhap10.mid Hungarian Rhapsody No. 10 (Preludio)
Liszt/liz_rhap12.mid Hungarian Rhapsody No. 12 in C-sharp minor
Liszt/liz_rhap15.mid Hungarian Rhapsody No. 15 (Rákóczi March)

# Felix Mendelssohn
Mendelssohn/mendel_op19_1.mid Song without Words, Op. 19 No. 1 (Sweet Remembrance)
Mendelssohn/mendel_op19_2.mid Song without Words, Op. 19 No. 2 (Regrets)
Mendelssohn/mendel_op19_3.mid Song without Words, Op. 19 No. 3 (Hunting Song)
Mendelssohn/mendel_op19_4.mid Song without Words, Op. 19 No. 4 (Confidence)
Mendelssohn/mendel_op19_5.mid Song without Words, Op. 19 No. 5 (Restlessness)
Mendelssohn/mendel_op19_6.mid Song without Words, Op. 19 No. 6 (Venetian Gondola Song)
Mendelssohn/mendel_op30_1.mid Song without Words, Op. 30 No. 1 (Contemplation)
Mendelssohn/mendel_op30_2.mid Song without Words, Op. 30 No. 2 (Unrest)
Mendelssohn/mendel_op30_3.mid Song without Words, Op. 30 No. 3 (Consolation)
Mendelssohn/mendel_op30_4.mid Song without Words, Op. 30 No. 4 (The Wanderer)
Mendelssohn/mendel_op30_5.mid Song without Words, Op. 30 No. 5 (The Brook)
Mendelssohn/mendel_op53_5.mid Song without Words, Op. 53 No. 5 (Folk Song)
Mendelssohn/mendel_op62_3.mid Song without Words, Op. 62 No. 3 (Funeral March)
Mendelssohn/mendel_op62_4.mid Song without Words, Op. 62 No. 4 (Morning Song)
Mendelssohn/mendel_op62_5.mid Song without Words, Op. 62 No. 5 (Venetian Gondola Song)

# Moritz Moszkowski
Moszkowski/mos_op36_6.mid Étincelles (Sparks), Op. 36 No. 6

# Wolfgang Amadeus Mozart
Mozart/mz_311_1.mid Sonata in D major, K. 311: I. Allegro con spirito
Mozart/mz_311_2.mid Sonata in D major, K. 311: II. Andante con espressione
Mozart/mz_311_3.mid Sonata in D major, K. 311: III. Rondo (Allegro)
Mozart/mz_330_1.mid Sonata in C major, K. 330: I. Allegro moderato
Mozart/mz_330_2.mid Sonata in C major, K. 330: II. Andante cantabile
Mozart/mz_330_3.mid Sonata in C major, K. 330: III. Allegretto
Mozart/mz_331_1.mid Sonata in A major, K. 331: I. Andante grazioso
Mozart/mz_331_2.mid Sonata in A major, K. 331: II. Menuetto
Mozart/mz_331_3.mid Sonata in A major, K. 331: III. Alla turca
Mozart/mz_332_1.mid Sonata in F major, K. 332: I. Allegro
Mozart/mz_332_2.mid Sonata in F major, K. 332: II. Adagio
Mozart/mz_332_3.mid Sonata in F major, K. 332: III. Allegro assai
Mozart/mz_333_1.mid Sonata in B-flat major, K. 333: I. Allegro
Mozart/mz_333_2.mid Sonata in B-flat major, K. 333: II. Andante cantabile
Mozart/mz_333_3.mid Sonata in B-flat major, K. 333: III. Allegretto grazioso
Mozart/mz_545_1.mid Sonata in C major, K. 545: I. Allegro
Mozart/mz_545_2.mid Sonata in C major, K. 545: II. Andante
Mozart/mz_545_3.mid Sonata in C major, K. 545: III. Rondo
Mozart/mz_570_1.mid Sonata in B-flat major, K. 570: I. Allegro
Mozart/mz_570_2.mid Sonata in B-flat major, K. 570: II. Adagio
Mozart/mz_570_3.mid Sonata in B-flat major, K. 570: III. Allegretto

# Modest Mussorgsky
Mussorgsky/muss_1.mid Pictures at an Exhibition: Promenade & Gnomus
Mussorgsky/muss_2.mid Pictures at an Exhibition: Promenade & The Old Castle
Mussorgsky/muss_3.mid Pictures at an Exhibition: Promenade & Tuileries
Mussorgsky/muss_4.mid Pictures at an Exhibition: Bydlo
Mussorgsky/muss_5.mid Pictures at an Exhibition: Promenade & Ballet of the Unhatched Chicks
Mussorgsky/muss_6.mid Pictures at an Exhibition: Samuel Goldenberg and Schmuyle
Mussorgsky/muss_7.mid Pictures at an Exhibition: Promenade, Limoges & Catacombae
Mussorgsky/muss_8.mid Pictures at an Exhibition: Baba-Yaga & The Great Gate of Kiev

# Sergei Rachmaninoff
Rachmaninoff/rac_op3_2.mid Prelude in C-sharp minor, Op. 3 No. 2
Rachmaninoff/rac_op23_2.mid Prelude in B-flat major, Op. 23 No. 2
Rachmaninoff/rac_op23_3.mid Prelude in D minor, Op. 23 No. 3
Rachmaninoff/rac_op23_5.mid Prelude in G minor, Op. 23 No. 5
Rachmaninoff/rac_op23_7.mid Prelude in C minor, Op. 23 No. 7
Rachmaninoff/rac_op32_1.mid Prelude in C major, Op. 32 No. 1
Rachmaninoff/rac_op32_13.mid Prelude in D-flat major, Op. 32 No. 13
Rachmaninoff/rac_op33_5.mid Étude-Tableau in E-flat minor, Op. 33 No. 5
Rachmaninoff/rac_op33_6.mid Étude-Tableau in E-flat major, Op. 33 No. 6
Rachmaninoff/rac_op33_8.mid Étude-Tableau in G minor, Op. 33 No. 8

# Maurice Ravel
Ravel/rav_eau.mid Jeux d'eau
Ravel/ravel_miroirs_1.mid Miroirs: I. Noctuelles
Ravel/rav_ondi.mid Gaspard de la nuit: I. Ondine
Ravel/rav_gib.mid Gaspard de la nuit: II. Le Gibet
Ravel/rav_scarbo.mid Gaspard de la nuit: III. Scarbo

# Franz Schubert
Schubert/schubert_D850_1.mid Sonata in D major, D. 850: I. Allegro vivace
Schubert/schubert_D850_2.mid Sonata in D major, D. 850: II. Con moto
Schubert/schubert_D850_3.mid Sonata in D major, D. 850: III. Scherzo (Allegro vivace)
Schubert/schubert_D850_4.mid Sonata in D major, D. 850: IV. Rondo (Allegro moderato)
Schubert/schub_d760_1.mid Wanderer Fantasy, D. 760: I. Allegro con fuoco ma non troppo
Schubert/schub_d760_2.mid Wanderer Fantasy, D. 760: II. Adagio
Schubert/schub_d760_3.mid Wanderer Fantasy, D. 760: III. Presto
Schubert/schub_d760_4.mid Wanderer Fantasy, D. 760: IV. Allegro
Schubert/schumm-1.mid Moment musical in C major, Op. 94 No. 1, D. 780
Schubert/schumm-2.mid Moment musical in A-flat major, Op. 94 No. 2, D. 780
Schubert/schumm-3.mid Moment musical in F minor, Op. 94 No. 3, D. 780
Schubert/schumm-4.mid Moment musical in C-sharp minor, Op. 94 No. 4, D. 780
Schubert/schumm-5.mid Moment musical in F minor, Op. 94 No. 5, D. 780
Schubert/schumm-6.mid Moment musical in A-flat major, Op. 94 No. 6, D. 780
Schubert/schu_143_1.mid Sonata in A minor, D. 784: I. Allegro giusto
Schubert/schu_143_2.mid Sonata in A minor, D. 784: II. Andante
Schubert/schu_143_3.mid Sonata in A minor, D. 784: III. Allegro vivace
Schubert/schuim-1.mid Impromptu in C minor, Op. 90 No. 1, D. 899
Schubert/schuim-2.mid Impromptu in E-flat major, Op. 90 No. 2, D. 899
Schubert/schuim-3.mid Impromptu in G-flat major, Op. 90 No. 3, D. 899
Schubert/schuim-4.mid Impromptu in A-flat major, Op. 90 No. 4, D. 899
Schubert/schubert_d935_1.mid Impromptu in F minor, Op. 142 No. 1, D. 935
Schubert/schubert_d935_2.mid Impromptu in A-flat major, Op. 142 No. 2, D. 935
Schubert/schubert_d935_3.mid Impromptu in B-flat major, Op. 142 No. 3, D. 935
Schubert/schubert_d935_4.mid Impromptu in F minor, Op. 142 No. 4, D. 935
Schubert/schub_d960_1.mid Sonata in B-flat major, D. 960: I. Molto moderato
Schubert/schub_d960_2.mid Sonata in B-flat major, D. 960: II. Andante sostenuto
Schubert/schub_d960_3.mid Sonata in B-flat major, D. 960: III. Scherzo (Allegro vivace con delicatezza)
Schubert/schub_d960_4.mid Sonata in B-flat major, D. 960: IV. Allegro ma non troppo

# Robert Schumann
Schumann/schum_abegg.mid Abegg Variations, Op. 1
Schumann/scn15_1.mid Kinderszenen, Op. 15 No. 1: Of Foreign Lands and People
Schumann/scn15_2.mid Kinderszenen, Op. 15 No. 2: A Curious Story
Schumann/scn15_3.mid Kinderszenen, Op. 15 No. 3: Blind Man's Buff
Schumann/scn15_4.mid Kinderszenen, Op. 15 No. 4: Pleading Child
Schumann/scn15_5.mid Kinderszenen, Op. 15 No. 5: Perfect Happiness
Schumann/scn15_6.mid Kinderszenen, Op. 15 No. 6: An Important Event
Schumann/scn15_7.mid Kinderszenen, Op. 15 No. 7: Träumerei
Schumann/scn15_8.mid Kinderszenen, Op. 15 No. 8: By the Fireside
Schumann/scn15_9.mid Kinderszenen, Op. 15 No. 9: Knight of the Hobby Horse
Schumann/scn15_10.mid Kinderszenen, Op. 15 No. 10: Almost Too Serious
Schumann/scn15_11.mid Kinderszenen, Op. 15 No. 11: Frightening
Schumann/scn15_12.mid Kinderszenen, Op. 15 No. 12: Child Falling Asleep
Schumann/scn15_13.mid Kinderszenen, Op. 15 No. 13: The Poet Speaks
Schumann/scn16_1.mid Kreisleriana, Op. 16 No. 1
Schumann/scn16_2.mid Kreisleriana, Op. 16 No. 2
Schumann/scn16_3.mid Kreisleriana, Op. 16 No. 3
Schumann/scn16_4.mid Kreisleriana, Op. 16 No. 4
Schumann/scn16_5.mid Kreisleriana, Op. 16 No. 5
Schumann/scn16_6.mid Kreisleriana, Op. 16 No. 6
Schumann/scn16_7.mid Kreisleriana, Op. 16 No. 7
Schumann/scn16_8.mid Kreisleriana, Op. 16 No. 8
Schumann/scn68_10.mid Album for the Young, Op. 68 No. 10: The Happy Farmer
Schumann/scn68_12.mid Album for the Young, Op. 68 No. 12: Knecht Ruprecht

# Christian Sinding
Sinding/fruehlingsrauschen.mid Rustle of Spring, Op. 32 No. 3

# Pyotr Ilyich Tchaikovsky
Tchaikovsky/ty_januar.mid The Seasons, Op. 37a: January (At the Fireside)
Tchaikovsky/ty_februar.mid The Seasons, Op. 37a: February (Carnival)
Tchaikovsky/ty_maerz.mid The Seasons, Op. 37a: March (Song of the Lark)
Tchaikovsky/ty_april.mid The Seasons, Op. 37a: April (Snowdrop)
Tchaikovsky/ty_mai.mid The Seasons, Op. 37a: May (Starlit Nights)
Tchaikovsky/ty_juni.mid The Seasons, Op. 37a: June (Barcarolle)
Tchaikovsky/ty_juli.mid The Seasons, Op. 37a: July (Song of the Reaper)
Tchaikovsky/ty_august.mid The Seasons, Op. 37a: August (Harvest)
Tchaikovsky/ty_september.mid The Seasons, Op. 37a: September (The Hunt)
Tchaikovsky/ty_oktober.mid The Seasons, Op. 37a: October (Autumn Song)
Tchaikovsky/ty_november.mid The Seasons, Op. 37a: November (Troika)
Tchaikovsky/ty_dezember.mid The Seasons, Op. 37a: December (Christmas)
`

const sourceDir = process.argv[2]
if (!sourceDir) {
  console.error('Give the path of the ClassicalPianoMIDI-dataset directory.')
  process.exit(1)
}

const outDir = 'public/music/classics'
rmSync(outDir, { recursive: true, force: true })
mkdirSync(outDir, { recursive: true })

interface Entry {
  path: string
  composer: string
  title: string
  seconds: number
  author: string
  source: string
  license: string
  licenseUrl: string
}

const entries: Entry[] = []
const ledger: string[] = [
  [
    'path',
    'source_file',
    'composer',
    'title',
    'author',
    'source_url',
    'license',
    'license_url',
  ].join('\t'),
]

let composer = ''
let index = 0
for (const rawLine of catalogue.trim().split('\n')) {
  const line = rawLine.trim()
  if (!line) continue
  if (line.startsWith('# ')) {
    composer = line.slice(2)
    if (!COMPOSER_PAGE[composer]) throw Error('Missing source page for ' + composer)
    continue
  }
  const space = line.indexOf(' ')
  if (space < 0) throw Error('Bad catalogue line: ' + line)
  const rel = line.slice(0, space)
  const title = line.slice(space + 1)
  const srcPath = `${sourceDir}/midis/${rel}`
  const bytes = readFileSync(srcPath)
  const latin = bytes.toString('latin1')
  if (!/Bernd\s+Kr|piano-midi\.de/i.test(latin))
    throw Error(`Missing Bernd Krueger attribution metadata in ${rel}`)
  const score = parseMidi(Uint8Array.from(bytes).buffer, rel)
  if (score.notes.length <= 20) throw Error(`Too few notes in ${rel}`)
  if (score.warnings.length) throw Error(`Warnings in ${rel}: ${score.warnings.join('; ')}`)

  index++
  const file = String(index).padStart(3, '0') + '.mid'
  const path = 'classics/' + file
  const source = COMPOSER_PAGE[composer]
  writeFileSync(`${outDir}/${file}`, bytes)
  entries.push({
    path,
    composer,
    title,
    seconds: Math.floor(score.duration),
    author: AUTHOR,
    source,
    license: LICENSE,
    licenseUrl: LICENSE_URL,
  })
  ledger.push([path, rel, composer, title, AUTHOR, source, LICENSE, LICENSE_URL].join('\t'))
}

writeFileSync(
  'packages/score/src/catalogue/classics.json',
  '[\n' + entries.map((e) => '  ' + JSON.stringify(e)).join(',\n') + '\n]\n',
)
writeFileSync(`${outDir}/LICENSES.tsv`, ledger.join('\n') + '\n')
console.log(
  `Imported ${entries.length} pieces across ${new Set(entries.map((e) => e.composer)).size} composers.`,
)
