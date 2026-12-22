// 設計データ。デスクトップ版（.casemk）と同じ JSON 形式（PascalCase）。
export interface Pt { X: number; Y: number }
export interface HoleItem {
  Face: string; Kind: string; U: number; V: number; W: number; H: number; Shape: string; Rotation: number;
  Count: number; Pitch: number; Label?: string; Auto?: boolean; AutoKey?: string;
}
export interface TextItem {
  Face: string; Text: string; U: number | null; V: number | null; Size: number; Font: string; Bold: boolean;
  Mode: string; Depth: number; Color: number; Rotation: number;
}
export interface ContentItem { PartId: string; X: number; Y: number; Rot: number; Standoff: number; Fastener: string; Guides: boolean; DisabledConnectors: string[] }
export interface PocketItem { Name: string; Outline: Pt[]; X: number; Y: number; Rot: number; Depth: number; Clearance: number; FingerNotch: boolean }
export interface CaseDesign {
  Version: number; Name: string; Shape: string; Outline: Pt[];
  InnerW: number; InnerD: number; InnerH: number; Wall: number; Floor: number; Corner: number; Clearance: number;
  LidType: string; LidThick: number; LipHeight: number; LipThick: number; LidScrew: string; LidFastener: string;
  BodyColor: number; LidColor: number; QuickVent: boolean; QuickCable: boolean; FeetRecess: boolean; MountTabs: boolean; DividersX: number; DividersY: number;
  Holes: HoleItem[]; Texts: TextItem[]; Contents: ContentItem[]; Pockets: PocketItem[];
}

export function newDesign(): CaseDesign {
  return {
    Version: 1, Name: '新しいケース', Shape: 'rect', Outline: [], InnerW: 80, InnerD: 60, InnerH: 30, Wall: 2, Floor: 2, Corner: 4, Clearance: 0.2,
    LidType: 'screw', LidThick: 2, LipHeight: 4, LipThick: 1.6, LidScrew: 'M3', LidFastener: 'tap', BodyColor: 1, LidColor: 1, QuickVent: false, QuickCable: false,
    FeetRecess: false, MountTabs: false, DividersX: 0, DividersY: 0, Holes: [], Texts: [], Contents: [], Pockets: [],
  };
}
export function newText(p: Partial<TextItem> = {}): TextItem {
  return { Face: 'lid', Text: 'MY CASE', U: null, V: null, Size: 8, Font: '', Bold: true, Mode: 'inlay', Depth: 0.6, Color: 2, Rotation: 0, ...p };
}
export function newContent(p: Partial<ContentItem>): ContentItem {
  return { PartId: '', X: 0, Y: 0, Rot: 0, Standoff: 5, Fastener: 'tap', Guides: true, DisabledConnectors: [], ...p };
}

/** JSON を読む（デスクトップ版の "NaN" も中央扱い） */
export function designFromJson(o: any): CaseDesign {
  const d = { ...newDesign(), ...o } as CaseDesign;
  d.Texts = (d.Texts || []).map((t: any) => newText({ ...t, U: typeof t.U === 'number' ? t.U : null, V: typeof t.V === 'number' ? t.V : null }));
  d.Holes = (d.Holes || []).map((h: any) => ({ Rotation: 0, Count: 1, Pitch: 4, ...h }));
  d.Contents = (d.Contents || []).map((c: any) => newContent(c));
  d.Pockets = d.Pockets || []; d.Outline = d.Outline || [];
  return d;
}
export function designToJson(d: CaseDesign): any {
  return { ...d, Holes: d.Holes.map(h => { const { Auto, AutoKey, ...r } = h; return r; }), Texts: d.Texts.map(t => ({ ...t, U: t.U ?? 'NaN', V: t.V ?? 'NaN' })) };
}
export const clone = <T>(x: T): T => JSON.parse(JSON.stringify(x));

// ---------------- 穴の種類 ----------------
export interface HoleKind { Key: string; Name: string; Category: string; W: number; H: number; Shape: string; Count?: number; Pitch?: number }
export const HoleKinds: HoleKind[] = [
  { Key: 'usbc', Name: 'USB-C', Category: 'コネクタ', W: 9.6, H: 4.0, Shape: 'pill' },
  { Key: 'microusb', Name: 'microUSB', Category: 'コネクタ', W: 8.6, H: 4.0, Shape: 'roundrect' },
  { Key: 'miniusb', Name: 'miniUSB', Category: 'コネクタ', W: 8.8, H: 4.8, Shape: 'roundrect' },
  { Key: 'usba', Name: 'USB-A', Category: 'コネクタ', W: 14, H: 7, Shape: 'roundrect' },
  { Key: 'usbb', Name: 'USB-B', Category: 'コネクタ', W: 13, H: 12, Shape: 'roundrect' },
  { Key: 'usba2', Name: 'USB-A ×2段', Category: 'コネクタ', W: 15, H: 16.5, Shape: 'roundrect' },
  { Key: 'hdmi', Name: 'HDMI', Category: 'コネクタ', W: 16, H: 7, Shape: 'roundrect' },
  { Key: 'minihdmi', Name: 'mini HDMI', Category: 'コネクタ', W: 12, H: 5, Shape: 'roundrect' },
  { Key: 'microhdmi', Name: 'micro HDMI', Category: 'コネクタ', W: 7.6, H: 4.2, Shape: 'roundrect' },
  { Key: 'rj45', Name: 'LAN (RJ45)', Category: 'コネクタ', W: 17, H: 14.5, Shape: 'rect' },
  { Key: 'dcjack', Name: 'DCジャック（基板）', Category: 'コネクタ', W: 9.5, H: 11.5, Shape: 'roundrect' },
  { Key: 'dcpanel', Name: 'DCジャック（パネル M8）', Category: 'コネクタ', W: 8.2, H: 8.2, Shape: 'round' },
  { Key: 'audio35', Name: '3.5mm オーディオ', Category: 'コネクタ', W: 6.5, H: 6.5, Shape: 'round' },
  { Key: 'microsd', Name: 'microSD', Category: 'コネクタ', W: 13, H: 3, Shape: 'roundrect' },
  { Key: 'sma', Name: 'SMA アンテナ', Category: 'コネクタ', W: 6.6, H: 6.6, Shape: 'round' },
  { Key: 'gland', Name: 'ケーブルグランド PG7', Category: 'コネクタ', W: 12.5, H: 12.5, Shape: 'round' },
  { Key: 'cable', Name: 'ケーブル穴 φ5', Category: 'コネクタ', W: 5, H: 5, Shape: 'round' },
  { Key: 'led3', Name: 'LED φ3', Category: '部品', W: 3.2, H: 3.2, Shape: 'round' },
  { Key: 'led5', Name: 'LED φ5', Category: '部品', W: 5.2, H: 5.2, Shape: 'round' },
  { Key: 'toggle', Name: 'トグルスイッチ φ6', Category: '部品', W: 6.2, H: 6.2, Shape: 'round' },
  { Key: 'push12', Name: '押しボタン φ12', Category: '部品', W: 12.2, H: 12.2, Shape: 'round' },
  { Key: 'push16', Name: '押しボタン φ16', Category: '部品', W: 16.2, H: 16.2, Shape: 'round' },
  { Key: 'pot', Name: 'ボリューム φ7', Category: '部品', W: 7.2, H: 7.2, Shape: 'round' },
  { Key: 'tact', Name: 'タクトスイッチ 6mm', Category: '部品', W: 6.6, H: 6.6, Shape: 'rect' },
  { Key: 'rocker', Name: 'ロッカースイッチ 13×19', Category: '部品', W: 13.2, H: 19.2, Shape: 'rect' },
  { Key: 'oled096', Name: 'OLED 0.96" 窓', Category: '表示', W: 27, H: 15, Shape: 'rect' },
  { Key: 'oled13', Name: 'OLED 1.3" 窓', Category: '表示', W: 32, H: 18, Shape: 'rect' },
  { Key: 'lcd1602', Name: 'LCD 1602 窓', Category: '表示', W: 72, H: 25, Shape: 'rect' },
  { Key: 'tft24', Name: 'TFT 2.4" 窓', Category: '表示', W: 50, H: 37, Shape: 'rect' },
  { Key: 'vent', Name: '通気スリット', Category: 'その他', W: 2, H: 14, Shape: 'pill', Count: 6, Pitch: 4.5 },
  { Key: 'round', Name: '丸穴', Category: 'その他', W: 6, H: 6, Shape: 'round' },
  { Key: 'rect', Name: '角穴', Category: 'その他', W: 10, H: 6, Shape: 'rect' },
  { Key: 'pill', Name: '長穴', Category: 'その他', W: 10, H: 4, Shape: 'pill' },
];
export const holeKind = (k: string) => HoleKinds.find(h => h.Key === k) || HoleKinds.find(h => h.Key === 'round')!;
export function makeHole(key: string, face: string, u: number, v: number): HoleItem {
  const k = holeKind(key);
  return { Face: face, Kind: key, U: u, V: v, W: k.W, H: k.H, Shape: k.Shape, Rotation: 0, Count: k.Count || 1, Pitch: k.Pitch || 4, Label: k.Name };
}

// ---------------- 部品 ----------------
export interface PartHole { X: number; Y: number; D: number }
export interface PartConnector { Name: string; Kind: string; Edge: string; Pos: number; Z: number; W: number; H: number; Overhang: number }
export interface PartDef {
  Id: string; Name: string; Category: string; W: number; D: number; Thick: number; CornerR: number; TopHeight: number; BottomHeight: number;
  Screw: string; Color: string; Note?: string; Holes: PartHole[]; Connectors: PartConnector[]; Outline: Pt[]; BuiltIn?: boolean;
}
const H = (X: number, Y: number, D: number): PartHole => ({ X, Y, D });
const C = (Name: string, Kind: string, Edge: string, Pos: number, Z: number, Overhang = 0): PartConnector => ({ Name, Kind, Edge, Pos, Z, W: 0, H: 0, Overhang });
const P = (p: Partial<PartDef> & { Id: string; Name: string; W: number; D: number }): PartDef => ({
  Category: '基板', Thick: 1.6, CornerR: 0, TopHeight: 5, BottomHeight: 0, Screw: 'M2.5', Color: '#2C8A4A', Holes: [], Connectors: [], Outline: [], BuiltIn: true, ...p,
});
const piHoles = [H(3.5, 3.5, 2.75), H(61.5, 3.5, 2.75), H(3.5, 52.5, 2.75), H(61.5, 52.5, 2.75)];
export const BuiltInParts: PartDef[] = [
  P({ Id: 'rpi-zero2w', Name: 'Raspberry Pi Zero 2 W / Zero W', W: 65, D: 30, CornerR: 3, TopHeight: 4, BottomHeight: 1.5, Holes: [H(3.5, 3.5, 2.75), H(61.5, 3.5, 2.75), H(3.5, 26.5, 2.75), H(61.5, 26.5, 2.75)],
    Connectors: [C('mini HDMI', 'minihdmi', 'front', 12.4, 1.6, 0.5), C('USB (データ)', 'microusb', 'front', 41.4, 1.3, 1), C('USB (電源)', 'microusb', 'front', 54, 1.3, 1), C('microSD', 'microsd', 'left', 16.9, 0.7, 2)],
    Note: 'GPIO にピンヘッダを付けるときは「上の高さ」を 9mm にしてください' }),
  P({ Id: 'rpi-5', Name: 'Raspberry Pi 5', W: 85, D: 56, CornerR: 3, TopHeight: 17, BottomHeight: 2, Holes: piHoles,
    Connectors: [C('USB-C 電源', 'usbc', 'front', 11.2, 1.6, 1), C('micro HDMI 0', 'microhdmi', 'front', 26, 1.5, 1), C('micro HDMI 1', 'microhdmi', 'front', 39.5, 1.5, 1), C('LAN', 'rj45', 'right', 10.2, 6.8, 2.5), C('USB 2.0', 'usba2', 'right', 29.1, 8, 2.5), C('USB 3.0', 'usba2', 'right', 47, 8, 2.5), C('microSD', 'microsd', 'left', 28, -1.5, 2)] }),
  P({ Id: 'rpi-4b', Name: 'Raspberry Pi 4 Model B', W: 85, D: 56, CornerR: 3, TopHeight: 17, BottomHeight: 2, Holes: piHoles,
    Connectors: [C('USB-C 電源', 'usbc', 'front', 11.2, 1.6, 1), C('micro HDMI 0', 'microhdmi', 'front', 26, 1.5, 1), C('micro HDMI 1', 'microhdmi', 'front', 39.5, 1.5, 1), C('オーディオ', 'audio35', 'front', 54, 3, 0.5), C('USB 2.0', 'usba2', 'right', 9, 8, 2.5), C('USB 3.0', 'usba2', 'right', 27, 8, 2.5), C('LAN', 'rj45', 'right', 45.75, 6.8, 2.5), C('microSD', 'microsd', 'left', 28, -1.5, 2)] }),
  P({ Id: 'rpi-3bp', Name: 'Raspberry Pi 3 Model B+', W: 85, D: 56, CornerR: 3, TopHeight: 17, BottomHeight: 2, Holes: piHoles,
    Connectors: [C('microUSB 電源', 'microusb', 'front', 10.6, 1.3, 1), C('HDMI', 'hdmi', 'front', 32, 3, 1), C('オーディオ', 'audio35', 'front', 53.5, 3, 0.5), C('LAN', 'rj45', 'right', 10.25, 6.8, 2.5), C('USB', 'usba2', 'right', 29, 8, 2.5), C('USB', 'usba2', 'right', 47, 8, 2.5), C('microSD', 'microsd', 'left', 28, -1.5, 2)] }),
  P({ Id: 'rpi-pico', Name: 'Raspberry Pi Pico / Pico W / Pico 2', W: 51, D: 21, TopHeight: 3.5, Screw: 'M2', Holes: [H(2, 4.8, 2.1), H(2, 16.2, 2.1), H(49, 4.8, 2.1), H(49, 16.2, 2.1)],
    Connectors: [C('microUSB', 'microusb', 'left', 10.5, 1.3, 1.3)], Note: 'ピンヘッダを下に付けるときは「下の高さ」を 8.5mm に' }),
  P({ Id: 'arduino-uno', Name: 'Arduino Uno R3', W: 68.6, D: 53.3, TopHeight: 12, BottomHeight: 2, Screw: 'M3', Color: '#1B6CA8', Holes: [H(13.97, 2.54, 3.2), H(15.24, 50.8, 3.2), H(66.04, 7.62, 3.2), H(66.04, 35.56, 3.2)],
    Connectors: [C('USB-B', 'usbb', 'left', 38.1, 5.5, 6.2), C('DCジャック', 'dcjack', 'left', 7.9, 5.5, 1.8)] }),
  P({ Id: 'arduino-nano', Name: 'Arduino Nano（ピンヘッダ付き）', W: 43.2, D: 18.5, TopHeight: 4.5, BottomHeight: 8.5, Screw: 'M2', Color: '#1B6CA8', Connectors: [C('miniUSB', 'miniusb', 'left', 9.25, 2, 1.5)], Note: 'ネジ穴が小さいので四隅ガイドで固定します' }),
  P({ Id: 'esp32-devkitc', Name: 'ESP32-DevKitC（38ピン）', W: 54.4, D: 27.9, TopHeight: 4, BottomHeight: 8.5, Color: '#222222', Connectors: [C('microUSB', 'microusb', 'left', 13.95, 1.5, 1)] }),
  P({ Id: 'esp32-devkitv1', Name: 'ESP32 DevKit V1（30ピン）', W: 51.5, D: 28.3, TopHeight: 4, BottomHeight: 8.5, Color: '#222222', Connectors: [C('microUSB', 'microusb', 'left', 14.15, 1.5, 1)] }),
  P({ Id: 'xiao', Name: 'Seeed XIAO シリーズ', W: 21, D: 17.8, TopHeight: 3.5, Color: '#333333', Connectors: [C('USB-C', 'usbc', 'left', 8.9, 1.6, 1.2)] }),
  P({ Id: 'rpi-3aplus', Name: 'Raspberry Pi 3 Model A+', W: 65, D: 56, CornerR: 3, TopHeight: 15, BottomHeight: 2, Holes: [H(3.5, 3.5, 2.75), H(61.5, 3.5, 2.75), H(3.5, 52.5, 2.75), H(61.5, 52.5, 2.75)],
    Connectors: [C('microUSB 電源', 'microusb', 'front', 10.6, 1.3, 1), C('HDMI', 'hdmi', 'front', 32, 3, 1), C('オーディオ', 'audio35', 'front', 53.5, 3, 0.5), C('USB', 'usba', 'right', 31.5, 4.5, 2.5), C('microSD', 'microsd', 'left', 28, -1.5, 2)] }),
  P({ Id: 'arduino-uno-r4', Name: 'Arduino Uno R4 Minima / WiFi', W: 68.6, D: 53.3, TopHeight: 12, BottomHeight: 2, Screw: 'M3', Color: '#1B6CA8', Holes: [H(13.97, 2.54, 3.2), H(15.24, 50.8, 3.2), H(66.04, 7.62, 3.2), H(66.04, 35.56, 3.2)],
    Connectors: [C('USB-C', 'usbc', 'left', 38.1, 1.7, 1.2), C('DCジャック', 'dcjack', 'left', 7.9, 5.5, 1.8)], Note: 'USB-C の位置は個体差があるので、手元の基板で確認してください' }),
  P({ Id: 'arduino-mega', Name: 'Arduino Mega 2560 R3', W: 101.6, D: 53.3, TopHeight: 12, BottomHeight: 2, Screw: 'M3', Color: '#1B6CA8',
    Holes: [H(13.97, 2.54, 3.2), H(15.24, 50.8, 3.2), H(66.04, 7.62, 3.2), H(66.04, 35.56, 3.2), H(90.17, 50.8, 3.2), H(96.52, 2.54, 3.2)],
    Connectors: [C('USB-B', 'usbb', 'left', 38.1, 5.5, 6.2), C('DCジャック', 'dcjack', 'left', 7.9, 5.5, 1.8)] }),
  P({ Id: 'arduino-nano-esp32', Name: 'Arduino Nano ESP32 / Nano Every（ピンヘッダ付き）', W: 45, D: 18, TopHeight: 4.5, BottomHeight: 8.5, Screw: 'M2', Color: '#1B6CA8', Connectors: [C('USB', 'usbc', 'left', 9, 1.7, 1)], Note: 'Nano Every は microUSB です（コネクタの種類を変えてください）' }),
  P({ Id: 'pro-micro', Name: 'Pro Micro（ATmega32U4 / RP2040）', W: 33, D: 18, TopHeight: 4, BottomHeight: 8.5, Color: '#222222', Connectors: [C('USB', 'usbc', 'left', 9, 1.6, 1)], Note: 'microUSB 版はコネクタの種類を変えてください' }),
  P({ Id: 'esp32-s3-devkitc', Name: 'ESP32-S3-DevKitC-1', W: 62.8, D: 25.4, TopHeight: 5, BottomHeight: 8.5, Color: '#222222', Connectors: [C('USB (UART)', 'microusb', 'left', 7.5, 1.5, 1), C('USB (ネイティブ)', 'microusb', 'left', 17.9, 1.5, 1)], Note: 'USB-C 版の互換基板はコネクタの種類を変えてください' }),
  P({ Id: 'esp32-cam', Name: 'ESP32-CAM', W: 27, D: 40.5, TopHeight: 7, BottomHeight: 8.5, Color: '#222222', Note: 'カメラの窓は「穴」タブでフタに追加してください（USB なし）' }),
  P({ Id: 'esp32-c3-supermini', Name: 'ESP32-C3 / S3 SuperMini', W: 23.5, D: 18, TopHeight: 3.5, BottomHeight: 0, Color: '#222222', Connectors: [C('USB-C', 'usbc', 'left', 9, 1.6, 1)] }),
  P({ Id: 'rp2040-zero', Name: 'RP2040-Zero（Waveshare）', W: 23.5, D: 18, TopHeight: 3.5, BottomHeight: 0, Color: '#222222', Connectors: [C('USB-C', 'usbc', 'left', 9, 1.6, 1)] }),
  P({ Id: 'd1-mini', Name: 'Wemos D1 mini（ESP8266 / ESP32）', W: 34.2, D: 25.6, TopHeight: 4, BottomHeight: 2.5, Color: '#1B6CA8', Connectors: [C('USB', 'microusb', 'left', 12.8, 1.5, 1)], Note: 'C3 mini など USB-C 版はコネクタの種類を変えてください' }),
  P({ Id: 'microbit-v2', Name: 'BBC micro:bit V2', W: 51.6, D: 42, Thick: 1.6, TopHeight: 6, BottomHeight: 4, Screw: 'M3', Color: '#222222', Connectors: [C('microUSB', 'microusb', 'back', 19, -1.6, 0.5), C('電池（JST）', 'rect', 'back', 33, -2.5, 0.5)], Note: 'フタに LED・ボタンの窓を「穴」タブで追加すると使いやすくなります' }),
  P({ Id: 'm5stack-core2', Name: 'M5Stack Core2 / CoreS3（本体ごと）', Category: 'モジュール', W: 54, D: 54, Thick: 0, CornerR: 4, TopHeight: 16, Color: '#333333', Connectors: [C('USB-C', 'usbc', 'left', 27, -7, 0.5)], Note: '本体ごと入れて固定する台座として使えます' }),
  P({ Id: 'm5stack-atoms3', Name: 'M5Stack ATOM / ATOMS3', Category: 'モジュール', W: 24, D: 24, Thick: 0, CornerR: 2, TopHeight: 10, Color: '#333333', Connectors: [C('USB-C', 'usbc', 'front', 12, -5, 0.5)] }),
  P({ Id: 'proto-7x9', Name: 'ユニバーサル基板 70×90', W: 90, D: 70, TopHeight: 15, BottomHeight: 2.5, Screw: 'M2', Color: '#C8A050', Holes: [H(2, 2, 2), H(88, 2, 2), H(2, 68, 2), H(88, 68, 2)] }),
  P({ Id: 'proto-5x7', Name: 'ユニバーサル基板 50×70', W: 70, D: 50, TopHeight: 15, BottomHeight: 2.5, Screw: 'M2', Color: '#C8A050', Holes: [H(2, 2, 2), H(68, 2, 2), H(2, 48, 2), H(68, 48, 2)] }),
  P({ Id: 'proto-c', Name: 'ユニバーサル基板 Cタイプ 72×47.5', W: 72, D: 47.5, TopHeight: 15, BottomHeight: 2.5, Screw: 'M3', Color: '#C8A050', Holes: [H(4, 4, 3.2), H(68, 4, 3.2), H(4, 43.5, 3.2), H(68, 43.5, 3.2)], Note: '穴位置は手元の基板で確認してください' }),
  P({ Id: 'bat-aa2', Name: '単3電池×2 ホルダー', Category: '電池', W: 58, D: 32, Thick: 0, TopHeight: 16, Color: '#555555' }),
  P({ Id: 'bat-18650', Name: '18650 ×1 ホルダー', Category: '電池', W: 77, D: 21, Thick: 0, TopHeight: 20, Color: '#555555' }),
  P({ Id: 'bat-9v', Name: '9V 電池', Category: '電池', W: 48.5, D: 26.5, Thick: 0, TopHeight: 17.5, Color: '#555555' }),
  P({ Id: 'lipo-1000', Name: 'LiPo 1000mAh（約 50×34×6）', Category: '電池', W: 50, D: 34, Thick: 0, TopHeight: 6, Color: '#888888' }),
];

const LS_KEY = 'casemaker.parts';
let userParts: PartDef[] | null = null;
const hasLS = () => typeof localStorage !== 'undefined';
export function getUserParts(): PartDef[] {
  if (userParts) return userParts;
  try { userParts = hasLS() ? JSON.parse(localStorage.getItem(LS_KEY) || '[]') : []; } catch { userParts = []; }
  userParts!.forEach(p => (p.BuiltIn = false));
  return userParts!;
}
export const allParts = () => [...BuiltInParts, ...getUserParts()];
export const getPart = (id: string) => allParts().find(p => p.Id === id);
export function saveUserPart(p: PartDef) {
  if (!p.Id || p.BuiltIn) p.Id = 'user-' + Math.random().toString(16).slice(2, 10);
  p.BuiltIn = false;
  const l = getUserParts().filter(x => x.Id !== p.Id); l.push(p); userParts = l;
  if (hasLS()) localStorage.setItem(LS_KEY, JSON.stringify(l));
}
export function deleteUserPart(id: string) {
  userParts = getUserParts().filter(x => x.Id !== id);
  if (hasLS()) localStorage.setItem(LS_KEY, JSON.stringify(userParts));
}
