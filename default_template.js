/* Built-in label template.
 * - Always listed in the 標籤範本 menu (cannot be deleted; saving under the same name keeps your own copy instead).
 * - Applied automatically the first time this page is opened in a browser (no saved settings yet).
 * Settings for a TSC TTP-345 with a two-across 30 x 20 mm roll, 2 mm column gap, printer driver paper 62 x 20 mm portrait.
 * Note: this repository is public on GitHub Pages; do not put customer data here.
 */
const DEFAULT_TEMPLATE = {
  app: 'ToolA_QR_Label', version: 1, builtin: true,
  name: '預設：30×20 一排 2 張（TSC TTP-345）',
  cfg: {
    company: 'ENDEX', url: 'www.endex.com.tw', urlPos: 'below',
    pn: 'MVS15-NCL-PX-01', volt: '48V', amp: '10A',
    lines: 'Model: {PN}\nRated Voltage: {V}\nMax Current: {A}\nNO: {NO}',
    code: 'MVS15',
    snTpl: '{P}{YYMMDD}{SEQ5}', noTpl: '{YYYYMMDD}-{SEQ3}', qrTpl: 'SN={SN};PN={PN};NO={NO}',
    w: 30, h: 20, qrmm: 14, pt: 4.5, ecl: 'H',
    mode: 'roll2', edge: 0, gap: 2, rot: '0', pageAuto: true,
    snUnder: true, border: false, qrOnly: false, textOnly: false,
    logoMode: 'none', qrLogo: false,
  },
  logo: '', qrIcon: '',
};
