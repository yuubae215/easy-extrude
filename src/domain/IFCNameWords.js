/**
 * IFCNameWords — the words people put in object names, mapped to the IFC class
 * they mean (ADR-186). Input vocabulary: matched against names, never shown.
 * Kept apart from IFCClassRegistry so the registry's labels stay under the UI
 * language census (ADR-161) while this file is declared as input words.
 */

/**
 * Field words → class (ADR-186). DECIDES, it does not rank: a word in an
 * object's name either names a class here or it does not (verb boundary
 * ADR-056/077 — no similarity, no corpus). Matching is on the lower-cased name —
 * a Latin word as a whole word only, a Japanese word anywhere;
 * the first row whose word appears wins, so longer / more specific words come
 * first. A new word is a new row.
 * @type {ReadonlyArray<readonly [string, string]>}
 */
export const IFC_NAME_WORDS = Object.freeze([
  ['plc盤', 'IfcElectricDistributionBoard'], ['制御盤', 'IfcElectricDistributionBoard'], ['操作盤', 'IfcElectricDistributionBoard'],
  ['control panel', 'IfcElectricDistributionBoard'], ['control cabinet', 'IfcElectricDistributionBoard'],
  ['plc', 'IfcController'], ['controller', 'IfcController'], ['コントローラ', 'IfcController'],
  ['安全柵', 'IfcRailing'], ['柵', 'IfcRailing'], ['フェンス', 'IfcRailing'], ['fence', 'IfcRailing'],
  ['guard', 'IfcRailing'], ['ガード', 'IfcRailing'],
  ['センサ', 'IfcSensor'], ['sensor', 'IfcSensor'], ['光電', 'IfcSensor'], ['カメラ', 'IfcSensor'], ['camera', 'IfcSensor'],
  ['シリンダ', 'IfcActuator'], ['cylinder', 'IfcActuator'], ['actuator', 'IfcActuator'], ['アクチュエータ', 'IfcActuator'],
  ['コンベア', 'IfcTransportElement'], ['コンベヤ', 'IfcTransportElement'], ['conveyor', 'IfcTransportElement'],
  ['作業台', 'IfcFurniture'], ['棚', 'IfcFurniture'], ['table', 'IfcFurniture'], ['shelf', 'IfcFurniture'],
  ['工程', 'IfcSpatialZone'], ['エリア', 'IfcSpatialZone'], ['zone', 'IfcSpatialZone'], ['area', 'IfcSpatialZone'],
  ['ステーション', 'IfcElementAssembly'], ['station', 'IfcElementAssembly'], ['セル', 'IfcElementAssembly'],
  ['cell', 'IfcElementAssembly'], ['架台', 'IfcElementAssembly'], ['pedestal', 'IfcElementAssembly'],
])
