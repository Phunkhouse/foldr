import type { Dict } from './en'

const count = (n: number) => n.toLocaleString('cs-CZ')
const items = (n: number) => `${count(n)} ${n === 1 ? 'položka' : n >= 2 && n <= 4 ? 'položky' : 'položek'}`

export const cs: Dict = {
  locale: 'cs-CZ',
  today: 'Dnes',
  yesterday: 'Včera',
  leftPane: 'Levý panel',
  rightPane: 'Pravý panel',
  paneWidth: 'Šířka panelů',
  files: 'Soubory',
  items,
  selected: (chosen, total) => `Vybráno ${count(chosen)} z ${count(total)}`,
  loading: 'Načítání…',
  unavailable: 'Složka není dostupná',
  back: 'Zpět',
  forward: 'Vpřed',
  parent: 'Nadřazená složka',
  refresh: 'Obnovit',
  chooseDisk: 'Vybrat disk',
  editPath: 'Přejít na cestu',
  fullPath: 'Úplná cesta ke složce',
  name: 'Název',
  size: 'Velikost',
  modified: 'Změněno',
  sortBy: (column, state) =>
    `Seřadit podle: ${column}${{ none: '', up: ', vzestupně', down: ', sestupně' }[state]}`,
  kinds: { folder: 'složka', package: 'balíček', file: 'soubor' },
  link: 'odkaz',
  emptyFolder: 'Složka je prázdná',
  onlyHidden: 'Složka obsahuje jen skryté položky',
  retry: 'Zkusit znovu',
  newFolder: 'Nová složka',
  newFolderName: 'Název nové složky',
  create: 'Vytvořit',
  newNameFor: (name) => `Nový název položky ${name}`,
  nowHidden: (name) => `Položka „${name}“ je skrytá, protože její název začíná tečkou.`,
  otherPath: 'Zadat jinou cestu',
  pairsUnchanged: 'Uložené dvojice zůstaly beze změny.',
  savedPairs: 'Uložené dvojice',
  managePairs: 'Uložit a spravovat dvojice',
  newPair: 'Název nové dvojice',
  save: 'Uložit',
  willSave: (left, right) => `Uloží se: ${left} + ${right}.`,
  pairName: (name) => `Název dvojice ${name}`,
  moveEarlier: (name) => `Posunout ${name} dopředu`,
  moveLater: (name) => `Posunout ${name} dozadu`,
  deleteLabel: (name) => `Smazat ${name}`,
  delete: 'Smazat',
  confirmDelete: 'Potvrdit smazání',
  deleteNote: 'Smazáním dvojice se její složky ani soubory nesmažou.',
  pairSaved: (name) => `Dvojice „${name}“ je uložená.`,
  settings: 'Nastavení',
  appearance: 'Vzhled',
  themes: { system: 'Systém', light: 'Světlý', dark: 'Tmavý' },
  language: 'Jazyk',
  showHidden: 'Zobrazit skryté soubory',
  closeMessage: 'Zavřít zprávu',
  errors: {
    notFound: 'Složka neexistuje. Možná byla přesunuta, přejmenována nebo smazána.',
    noAccess:
      'Foldr nemá oprávnění tuto položku otevřít. Zkontrolujte oprávnění položky a sekci Soubory a složky v Nastavení systému.',
    notFolder: 'Tato cesta vede k souboru. Zadejte cestu ke složce.',
    diskOff: (disk) => `Disk „${disk}“ není připojený. Připojte ho a zkuste to znovu.`,
    invalidPath: 'Zadejte úplnou cestu, která začíná znakem / nebo ~/.',
    changed: 'Položka se změnila nebo už neexistuje. Seznam byl obnoven.',
    openFailed: 'macOS nemohl soubor otevřít. Pro tento typ souboru možná není k dispozici žádná aplikace.',
    nameRequired: 'Zadejte název.',
    nameInvalid: 'Tento název tu nelze použít. Název například nesmí obsahovat znak „/“.',
    nameTooLong: 'Název je příliš dlouhý.',
    nameTaken: 'V této složce už je položka se stejným názvem. Zvolte jiný.',
    notAllowed:
      'macOS tuto změnu nepovolil. Položka může být uzamčená nebo nemáte oprávnění tuto složku měnit.',
    readOnly: 'Disk je jen pro čtení, takže se nic nezměnilo.',
    renameUnsupported:
      'Na tomto disku Foldr nedokáže položky bezpečně přejmenovat, takže se nic nezměnilo. Toto omezení mají disky exFAT a FAT.',
    pathNotSupported: 'Tuto složku nelze uložit, protože její cesta obsahuje nepodporované znaky.',
    saveFailed: 'Nastavení se nepodařilo uložit. Zkontrolujte volné místo na spouštěcím disku.',
    settingsLocked:
      'Foldr tuto změnu neuložil, protože nastavení nelze bezpečně přečíst nebo pochází z novější verze.',
    internal: 'Došlo k neočekávané chybě. Zkuste to znovu.',
  },
  notices: {
    recovered: (file) =>
      `Soubor ${file} byl poškozený, a proto Foldr obnovil poslední zálohu. Poslední změny mohou chybět. Pokud Foldr poškozený soubor našel, uložil jeho kopii.`,
    reset: (file) =>
      `Soubor ${file} byl poškozený a neměl použitelnou zálohu, a proto Foldr použil výchozí nastavení. Pokud poškozený soubor našel, uložil jeho kopii.`,
    locked: (file) =>
      `Soubor ${file} nelze bezpečně přečíst nebo pochází z novější verze Foldru. Foldr ho nepřepíše, takže se změny v něm neuloží.`,
  },
  access: {
    section: 'Přístup k souborům',
    title: 'Povolte Foldru přístup jednou',
    lead: 'Zapněte pro Foldr plný přístup k disku, aby se macOS nemusel ptát na každou chráněnou složku.',
    lostTitle: 'Foldr znovu potřebuje přístup',
    lostLead:
      'Plný přístup k disku byl dříve zapnutý, ale teď se zdá být vypnutý. Může se to stát, když ho vypnete, nebo po aktualizaci.',
    steps: [
      'Klikněte na Otevřít Nastavení systému. Pokud je to potřeba, vyberte Plný přístup k disku.',
      'Foldr v seznamu nejspíš ještě nebude. Klikněte pod seznamem na +, otevřete Aplikace a vyberte Foldr. Pokud už v seznamu je, zapněte ho. macOS může požádat o heslo.',
      'Pokud vás o to macOS požádá, Foldr ukončete a znovu otevřete.',
    ],
    riskTitle: 'Foldr tím získá přístup k velkému množství dat',
    risk: 'Patří sem data z aplikací Mail, Zprávy a Safari i zálohy Time Machine. macOS se nebude ptát, než Foldr tato data přečte nebo změní. Přístup můžete kdykoli vypnout.',
    narrow:
      'V systému macOS 27.3 nebo novějším možná budete moct místo toho vybrat jen určité složky. Foldr pak může dál ukazovat, že je plný přístup k disku vypnutý.',
    openSettings: 'Otevřít Nastavení systému',
    showApp: 'Zobrazit Foldr ve Finderu',
    check: 'Zkontrolovat znovu',
    notNow: 'Teď ne',
    stillOff:
      'Plný přístup k disku se stále zdá být vypnutý. Pokud jste ho právě zapnuli, Foldr ukončete a znovu otevřete.',
    unknown:
      'Foldr nedokáže zjistit, zda je plný přístup k disku zapnutý. Pokračovat můžete tlačítkem Teď ne.',
    states: {
      on: 'Plný přístup k disku je zapnutý.',
      off: 'Plný přístup k disku je vypnutý.',
      unknown: 'Foldr nedokáže zjistit, zda je plný přístup k disku zapnutý.',
    },
  },
  startFailed: 'Foldr se nepodařilo spustit. Ukončete ho a znovu otevřete.',
}
