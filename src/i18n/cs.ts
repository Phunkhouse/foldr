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
  otherPath: 'Zadat jinou cestu',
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
    pathNotSupported: 'Tuto složku nelze uložit, protože její cesta obsahuje nepodporované znaky.',
    saveFailed: 'Nastavení se nepodařilo uložit. Zkontrolujte volné místo na spouštěcím disku.',
    settingsLocked:
      'Foldr tuto změnu neuložil, protože nastavení nelze bezpečně přečíst nebo pochází z novější verze.',
    internal: 'Došlo k neočekávané chybě. Zkuste to znovu.',
  },
  startFailed: 'Foldr se nepodařilo spustit. Ukončete ho a znovu otevřete.',
}
