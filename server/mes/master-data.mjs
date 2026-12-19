export const FLOORS = [
  { code: '2F', name: '二楼 · 主生产区', shift: '早班 08:00–20:00', targetPerHour: 12 },
  { code: '3F', name: '三楼 · 焊接装配区', shift: '早班 08:00–20:00', targetPerHour: 10 },
];

export const PROCESSES = [
  { code: 'P01', name: '贴片组装', seq: 1, floor: '2F' },
  { code: 'P02', name: '波峰焊接', seq: 2, floor: '3F' },
  { code: 'P03', name: '老化测试', seq: 3, floor: '2F' },
  { code: 'P04', name: '终检包装', seq: 4, floor: '2F' },
];

export const STATIONS = [
  { code: 'ST-02-01', name: '二楼贴片工位 A', floor: '2F', processCode: 'P01', team: '模块一班', status: 'ONLINE' },
  { code: 'ST-03-01', name: '三楼波峰焊工位 B', floor: '3F', processCode: 'P02', team: '焊接二班', status: 'ONLINE' },
  { code: 'ST-02-02', name: '二楼老化测试架 C', floor: '2F', processCode: 'P03', team: '测试班', status: 'ONLINE' },
  { code: 'ST-02-03', name: '二楼终检扫码台 D', floor: '2F', processCode: 'P04', team: '质检班', status: 'ONLINE' },
];

export function getMasterData() {
  return {
    floors: FLOORS.map((f) => ({ ...f })),
    processes: PROCESSES.map((p) => ({ ...p })),
    stations: STATIONS.map((s) => ({ ...s })),
  };
}
