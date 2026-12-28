import type { LocaleCode } from "./types";

export interface Translations {
  appName: string;
  statusRealGps: string;
  statusSimulating: string;
  themeSystem: string;
  themeLight: string;
  themeDark: string;
  themeLabel: string;
  languageLabel: string;
  deviceSection: string;
  selectAllDevices: string;
  activeCountSuffix: string;
  refreshDevices: string;
  noDevicesFound: string;
  noDeviceSelected: string;
  modeFixed: string;
  modeRoute: string;
  modeJoystick: string;
  searchPlaceholder: string;
  searchNoResults: string;
  searchDirectCoords: string;
  searchClear: string;
  resolvingAddress: string;
  savedPlacesBtn: string;
  favoritesTab: string;
  recentsTab: string;
  noFavorites: string;
  noRecents: string;
  addFavoriteBtn: string;
  favoriteNamePlaceholder: string;
  saveBtn: string;
  cancelBtn: string;
  savedSuccess: string;
  storageLocationLabel: string;
  exportFavorites: string;
  importFavorites: string;
  destinationCoords: string;
  latitude: string;
  longitude: string;
  jumpDistance: string;
  suggestedCooldown: string;
  minutesShort: string;
  secondsShort: string;
  applyFixedAction: string;
  routeTitle: string;
  stopSingular: string;
  stopPlural: string;
  stopsListLabel: string;
  defaultPauseLabel: string;
  noPause: string;
  waitingAtStop: string;
  skipWaitBtn: string;
  routeEmptyHint: string;
  snapToStreets: string;
  undoPoint: string;
  reverseRoute: string;
  clearRoute: string;
  totalDistance: string;
  estimatedTime: string;
  loopRoute: string;
  startRoute: string;
  pauseRoute: string;
  importGpx: string;
  exportGpx: string;
  gpxImported: string;
  gpxExported: string;
  gpxInvalid: string;
  routeFinished: string;
  joystickTitle: string;
  joystickHint: string;
  joystickMoving: string;
  speedTitle: string;
  speedWalk: string;
  speedBike: string;
  speedCar: string;
  naturalVariation: string;
  activeGpsLabel: string;
  copyCoords: string;
  restoreRealGps: string;
  followCamera: string;
  recenterMap: string;
  mapLayerAuto: string;
  mapLayerDetailed: string;
  mapLayerOsm: string;
  mapLayerSatellite: string;
  cooldownActive: string;
  readyPrompt: string;
  simulationStopped: string;
  selectedPlace: string;
  appliedLocation: string;
  cardinalN: string;
  cardinalS: string;
  cardinalE: string;
  cardinalW: string;
}

export const TRANSLATIONS: Record<LocaleCode, Translations> = {
  "pt-BR": {
    appName: "PinPoint GPS",
    statusRealGps: "GPS Original",
    statusSimulating: "Simulando",
    themeSystem: "Sistema",
    themeLight: "Claro",
    themeDark: "Escuro",
    themeLabel: "Aparência",
    languageLabel: "Idioma",
    deviceSection: "Dispositivos",
    selectAllDevices: "Todos",
    activeCountSuffix: "alvo(s)",
    refreshDevices: "Atualizar dispositivos conectados",
    noDevicesFound: "Nenhum aparelho detectado via USB ou Wi-Fi. Desbloqueie o iPhone na mesma rede (ou conecte o cabo) e clique em atualizar.",
    noDeviceSelected: "Marque pelo menos um dispositivo antes de iniciar.",
    modeFixed: "Ponto Fixo",
    modeRoute: "Rota",
    modeJoystick: "Joystick",
    searchPlaceholder: "Buscar endereço, local ou -23.5614, -46.6558",
    searchNoResults: "Nenhum endereço encontrado.",
    searchDirectCoords: "Ir para coordenadas",
    searchClear: "Limpar busca",
    resolvingAddress: "Identificando endereço…",
    savedPlacesBtn: "Salvos",
    favoritesTab: "Favoritos",
    recentsTab: "Recentes",
    noFavorites: "Nenhum local favorito salvo.",
    noRecents: "Nenhum histórico nesta sessão.",
    addFavoriteBtn: "Salvar",
    favoriteNamePlaceholder: "Nome do local favorito…",
    saveBtn: "Salvar",
    cancelBtn: "Cancelar",
    savedSuccess: "Local salvo nos favoritos.",
    storageLocationLabel: "Armazenamento",
    exportFavorites: "Exportar JSON",
    importFavorites: "Importar JSON",
    destinationCoords: "Localização Fixa",
    latitude: "Latitude",
    longitude: "Longitude",
    jumpDistance: "Distância",
    suggestedCooldown: "Espera sugerida",
    minutesShort: "min",
    secondsShort: "s",
    applyFixedAction: "Definir Localização",
    routeTitle: "Trajeto",
    stopSingular: "parada",
    stopPlural: "paradas",
    stopsListLabel: "Paradas e pausas",
    defaultPauseLabel: "Pausa por parada",
    noPause: "Sem pausa",
    waitingAtStop: "Pausa na Parada",
    skipWaitBtn: "Avançar",
    routeEmptyHint: "Clique no mapa ou pesquise um local para adicionar paradas. Arraste os marcadores numerados para ajustar.",
    snapToStreets: "Seguir traçado das ruas",
    undoPoint: "Desfazer última parada",
    reverseRoute: "Inverter sentido",
    clearRoute: "Limpar trajeto",
    totalDistance: "Extensão",
    estimatedTime: "Duração est.",
    loopRoute: "Repetir continuamente",
    startRoute: "Iniciar Trajeto",
    pauseRoute: "Pausar Trajeto",
    importGpx: "Importar GPX",
    exportGpx: "Exportar GPX",
    gpxImported: "Rota GPX carregada",
    gpxExported: "Arquivo GPX exportado",
    gpxInvalid: "Nenhum ponto válido encontrado no arquivo GPX.",
    routeFinished: "Trajeto concluído no destino final.",
    joystickTitle: "Controle Manual 360°",
    joystickHint: "Arraste o controle ou use WASD / Setas",
    joystickMoving: "Direção",
    speedTitle: "Velocidade",
    speedWalk: "A pé",
    speedBike: "Ciclo",
    speedCar: "Veículo",
    naturalVariation: "Oscilação natural (±10%)",
    activeGpsLabel: "Posição Atual",
    copyCoords: "Copiar coordenadas",
    restoreRealGps: "Restaurar GPS Original",
    followCamera: "Seguir posição automaticamente",
    recenterMap: "Centralizar na posição atual",
    mapLayerAuto: "Padrão",
    mapLayerDetailed: "Detalhado",
    mapLayerOsm: "OSM Rua",
    mapLayerSatellite: "Satélite",
    cooldownActive: "Espera recomendada",
    readyPrompt: "Selecione um ponto no mapa ou pesquise um endereço.",
    simulationStopped: "Simulação encerrada e GPS original restaurado.",
    selectedPlace: "Selecionado",
    appliedLocation: "Localização ativa",
    cardinalN: "N",
    cardinalS: "S",
    cardinalE: "L",
    cardinalW: "O",
  },
  es: {
    appName: "PinPoint GPS",
    statusRealGps: "GPS Original",
    statusSimulating: "Simulando",
    themeSystem: "Sistema",
    themeLight: "Claro",
    themeDark: "Oscuro",
    themeLabel: "Apariencia",
    languageLabel: "Idioma",
    deviceSection: "Dispositivos",
    selectAllDevices: "Todos",
    activeCountSuffix: "activo(s)",
    refreshDevices: "Actualizar dispositivos conectados",
    noDevicesFound: "Ningún dispositivo detectado por USB o Wi-Fi. Desbloquee el iPhone en la misma red (o conecte el cable) y pulse actualizar.",
    noDeviceSelected: "Marque al menos un dispositivo antes de iniciar.",
    modeFixed: "Punto Fijo",
    modeRoute: "Ruta",
    modeJoystick: "Joystick",
    searchPlaceholder: "Buscar dirección, lugar o -23.5614, -46.6558",
    searchNoResults: "No se encontraron direcciones.",
    searchDirectCoords: "Ir a coordenadas",
    searchClear: "Limpiar búsqueda",
    resolvingAddress: "Identificando dirección…",
    savedPlacesBtn: "Guardados",
    favoritesTab: "Favoritos",
    recentsTab: "Recientes",
    noFavorites: "No hay lugares favoritos guardados.",
    noRecents: "Sin historial en esta sesión.",
    addFavoriteBtn: "Guardar",
    favoriteNamePlaceholder: "Nombre del favorito…",
    saveBtn: "Guardar",
    cancelBtn: "Cancelar",
    savedSuccess: "Lugar guardado en favoritos.",
    storageLocationLabel: "Almacenamiento",
    exportFavorites: "Exportar JSON",
    importFavorites: "Importar JSON",
    destinationCoords: "Ubicación Fija",
    latitude: "Latitud",
    longitude: "Longitud",
    jumpDistance: "Distancia",
    suggestedCooldown: "Espera sugerida",
    minutesShort: "min",
    secondsShort: "s",
    applyFixedAction: "Fijar Ubicación",
    routeTitle: "Trayecto",
    stopSingular: "parada",
    stopPlural: "paradas",
    stopsListLabel: "Paradas y pausas",
    defaultPauseLabel: "Pausa por parada",
    noPause: "Sin pausa",
    waitingAtStop: "Pausa en Parada",
    skipWaitBtn: "Saltar",
    routeEmptyHint: "Haga clic en el mapa o busque una dirección para añadir paradas. Arrastre los puntos numerados para ajustar.",
    snapToStreets: "Seguir trazado de calles",
    undoPoint: "Deshacer última parada",
    reverseRoute: "Invertir sentido",
    clearRoute: "Limpiar ruta",
    totalDistance: "Extensión",
    estimatedTime: "Duración est.",
    loopRoute: "Repetir continuamente",
    startRoute: "Iniciar Ruta",
    pauseRoute: "Pausar Ruta",
    importGpx: "Importar GPX",
    exportGpx: "Exportar GPX",
    gpxImported: "Ruta GPX cargada",
    gpxExported: "Archivo GPX exportado",
    gpxInvalid: "No se encontraron puntos válidos en el archivo GPX.",
    routeFinished: "Ruta finalizada en el destino.",
    joystickTitle: "Control Manual 360°",
    joystickHint: "Arrastre el control o use WASD / Flechas",
    joystickMoving: "Rumbo",
    speedTitle: "Velocidad",
    speedWalk: "A pie",
    speedBike: "Bici",
    speedCar: "Auto",
    naturalVariation: "Variación natural (±10%)",
    activeGpsLabel: "Posición Actual",
    copyCoords: "Copiar coordenadas",
    restoreRealGps: "Restaurar GPS Original",
    followCamera: "Seguir posición automáticamente",
    recenterMap: "Centrar en posición actual",
    mapLayerAuto: "Estándar",
    mapLayerDetailed: "Detallado",
    mapLayerOsm: "OSM Calle",
    mapLayerSatellite: "Satélite",
    cooldownActive: "Espera recomendada",
    readyPrompt: "Seleccione un punto en el mapa o busque una dirección.",
    simulationStopped: "Simulación detenida y GPS original restaurado.",
    selectedPlace: "Seleccionado",
    appliedLocation: "Ubicación activa",
    cardinalN: "N",
    cardinalS: "S",
    cardinalE: "E",
    cardinalW: "O",
  },
  en: {
    appName: "PinPoint GPS",
    statusRealGps: "Original GPS",
    statusSimulating: "Simulating",
    themeSystem: "System",
    themeLight: "Light",
    themeDark: "Dark",
    themeLabel: "Appearance",
    languageLabel: "Language",
    deviceSection: "Devices",
    selectAllDevices: "All",
    activeCountSuffix: "selected",
    refreshDevices: "Refresh connected devices",
    noDevicesFound: "No devices detected over USB or Wi-Fi. Unlock your iPhone on the same network (or plug in USB) and click refresh.",
    noDeviceSelected: "Select at least one device before starting.",
    modeFixed: "Fixed Point",
    modeRoute: "Route",
    modeJoystick: "Joystick",
    searchPlaceholder: "Search address, place or 40.7828, -73.9653",
    searchNoResults: "No matching places found.",
    searchDirectCoords: "Go to coordinates",
    searchClear: "Clear search",
    resolvingAddress: "Resolving address…",
    savedPlacesBtn: "Saved",
    favoritesTab: "Favorites",
    recentsTab: "Recents",
    noFavorites: "No favorite places saved yet.",
    noRecents: "No recent locations in this session.",
    addFavoriteBtn: "Save",
    favoriteNamePlaceholder: "Favorite place name…",
    saveBtn: "Save",
    cancelBtn: "Cancel",
    savedSuccess: "Saved to favorites.",
    storageLocationLabel: "Storage",
    exportFavorites: "Export JSON",
    importFavorites: "Import JSON",
    destinationCoords: "Fixed Location",
    latitude: "Latitude",
    longitude: "Longitude",
    jumpDistance: "Distance",
    suggestedCooldown: "Suggested wait",
    minutesShort: "min",
    secondsShort: "s",
    applyFixedAction: "Set Location",
    routeTitle: "Route",
    stopSingular: "stop",
    stopPlural: "stops",
    stopsListLabel: "Stops & pauses",
    defaultPauseLabel: "Pause per stop",
    noPause: "No pause",
    waitingAtStop: "Paused at Stop",
    skipWaitBtn: "Skip",
    routeEmptyHint: "Click on the map or search an address to add stops. Drag numbered markers to fine-tune.",
    snapToStreets: "Follow street network",
    undoPoint: "Undo last stop",
    reverseRoute: "Reverse direction",
    clearRoute: "Clear route",
    totalDistance: "Distance",
    estimatedTime: "Est. duration",
    loopRoute: "Repeat continuously",
    startRoute: "Start Route",
    pauseRoute: "Pause Route",
    importGpx: "Import GPX",
    exportGpx: "Export GPX",
    gpxImported: "GPX route loaded",
    gpxExported: "GPX file exported",
    gpxInvalid: "No valid coordinates found in GPX file.",
    routeFinished: "Reached final route destination.",
    joystickTitle: "360° Manual Control",
    joystickHint: "Drag control or use WASD / Arrow keys",
    joystickMoving: "Heading",
    speedTitle: "Speed",
    speedWalk: "Walk",
    speedBike: "Cycle",
    speedCar: "Drive",
    naturalVariation: "Natural variation (±10%)",
    activeGpsLabel: "Current Position",
    copyCoords: "Copy coordinates",
    restoreRealGps: "Restore Original GPS",
    followCamera: "Follow current position",
    recenterMap: "Center on current position",
    mapLayerAuto: "Standard",
    mapLayerDetailed: "Detailed",
    mapLayerOsm: "OSM Street",
    mapLayerSatellite: "Satellite",
    cooldownActive: "Recommended wait",
    readyPrompt: "Click on the map or search an address to choose a location.",
    simulationStopped: "Simulation stopped and original GPS restored.",
    selectedPlace: "Selected",
    appliedLocation: "Active location",
    cardinalN: "N",
    cardinalS: "S",
    cardinalE: "E",
    cardinalW: "W",
  },
};

export function detectDefaultLocale(): LocaleCode {
  if (typeof navigator === "undefined") return "pt-BR";
  const lang = (navigator.language || "").toLowerCase();
  if (lang.startsWith("pt")) return "pt-BR";
  if (lang.startsWith("es")) return "es";
  return "en";
}
