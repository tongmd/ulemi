import Foundation
import Combine
import CoreBluetooth
import CoreMotion
import CoreLocation
import Network

struct DiscoveredDevice: Identifiable {
    let id: String
    let name: String
    let detail: String
    var metadata: [String: String] = [:]
}

// All hardware is foreground-only, explicit and native. No data is injected into
// web pages unless the user explicitly adds an observation snapshot to the
// current instruction. No device commands are sent.
final class DeviceAccessModel: NSObject, ObservableObject, CBCentralManagerDelegate, CLLocationManagerDelegate {
    @Published private(set) var bluetoothStatus = localText("Find nearby Bluetooth LE devices.", "查找附近的低功耗蓝牙设备。")
    @Published private(set) var networkStatus = localText("Find HTTP and MQTT services on your Wi-Fi network.", "查找当前 Wi-Fi 网络中的 HTTP 和 MQTT 服务。")
    @Published private(set) var sensorStatus = localText("Read live motion sensors on this phone.", "读取手机运动传感器的实时数据。")
    @Published private(set) var locationStatus = localText("Request one current location.", "获取一次当前位置。")
    @Published private(set) var bluetoothDevices: [DiscoveredDevice] = []
    @Published private(set) var networkDevices: [DiscoveredDevice] = []
    @Published private(set) var sensorReadings: [String: String] = [:]
    @Published private(set) var scanningBluetooth = false
    @Published private(set) var scanningNetwork = false
    @Published private(set) var readingSensors = false
    @Published private(set) var locating = false
    @Published private(set) var observations: [String: DeviceObservation] = [:]

    func record(_ observation: DeviceObservation) {
        guard observation.values.values.allSatisfy({ $0.isFinite }) else {
            sensorStatus = localText("A sensor returned an invalid reading. Start readings again.", "传感器读数无效，请重新开始读取。")
            return
        }
        observations[observation.id] = observation
    }
    func snapshot() -> DeviceObservationEnvelope {
        DeviceObservationEnvelope(createdAt: Date(), observations: Array(observations.values), availability: [localText("Bluetooth", "蓝牙"): bluetoothStatus, localText("Local network", "局域网"): networkStatus, localText("Sensors", "传感器"): sensorStatus, localText("Location", "位置"): locationStatus])
    }
    private func clearObservations(_ prefix: String) { observations = observations.filter { !$0.key.hasPrefix(prefix) } }

    private var central: CBCentralManager?
    private var browsers: [NWBrowser] = []
    private let motion = CMMotionManager()
    private let altimeter = CMAltimeter()
    private var locationManager: CLLocationManager?
    private var bluetoothSession = DevicePermissionWindow()
    private var networkSession = DeviceAccessSession()
    private var sensorSession = DeviceAccessSession()
    private var locationSession = DevicePermissionWindow()
    private var timeouts: [String: DispatchWorkItem] = [:]
    private var networkResults: [String: [DiscoveredDevice]] = [:]

    private func timeout(_ name: String, seconds: Double, action: @escaping () -> Void) {
        timeouts.removeValue(forKey: name)?.cancel()
        let work = DispatchWorkItem(block: action)
        timeouts[name] = work
        DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: work)
    }
    private func cancelTimeout(_ name: String) { timeouts.removeValue(forKey: name)?.cancel() }

    func startBluetooth() {
        stopBluetooth()
        bluetoothDevices = []; clearObservations("ble:")
        scanningBluetooth = true
        _ = bluetoothSession.begin()
        bluetoothStatus = localText("Waiting for Bluetooth…", "正在等待蓝牙…")
        // Use a new delegate identity for each scan, preventing queued callbacks
        // from an earlier scan from appearing in a later one.
        central = CBCentralManager(delegate: self, queue: .main)
    }
    func stopBluetooth(message: String = localText("Bluetooth scan stopped.", "蓝牙扫描已停止。")) {
        bluetoothSession.stop(); cancelTimeout("bluetooth")
        central?.stopScan(); central?.delegate = nil; central = nil; scanningBluetooth = false
        bluetoothStatus = message
    }
    func centralManagerDidUpdateState(_ central: CBCentralManager) {
        guard central === self.central, scanningBluetooth, bluetoothSession.id != nil else { return }
        switch central.state {
        case .poweredOn:
            guard let ticket = bluetoothSession.startAuthorizedOperation() else { return }
            bluetoothStatus = localText("Scanning for nearby devices…", "正在扫描附近的设备…")
            central.scanForPeripherals(withServices: nil, options: [CBCentralManagerScanOptionAllowDuplicatesKey: false])
            timeout("bluetooth", seconds: DeviceAccessPolicy.discoverySeconds) { [weak self] in
                guard let self, self.bluetoothSession.accepts(ticket) else { return }
                self.stopBluetooth(message: localText("Scan finished. Tap Scan to search again.", "扫描完成，轻点扫描设备可重新搜索。"))
            }
        case .unauthorized: stopBluetooth(message: localText("Bluetooth access is denied. Enable it in Settings.", "无法访问蓝牙，请在设置中允许访问。"))
        case .poweredOff: stopBluetooth(message: localText("Bluetooth is off. Turn it on in Settings, then scan again.", "蓝牙已关闭，请在设置中打开后重试。"))
        case .unsupported: stopBluetooth(message: localText("Bluetooth LE is unavailable on this device.", "此设备不支持低功耗蓝牙。"))
        case .resetting, .unknown: bluetoothStatus = localText("Waiting for Bluetooth…", "正在等待蓝牙…")
        @unknown default: stopBluetooth(message: localText("Bluetooth is unavailable.", "蓝牙不可用。"))
        }
    }
    func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral,
                        advertisementData: [String: Any], rssi RSSI: NSNumber) {
        guard central === self.central, scanningBluetooth, bluetoothSession.id != nil else { return }
        let id = peripheral.identifier.uuidString
        let name = advertisementData[CBAdvertisementDataLocalNameKey] as? String ?? peripheral.name ?? localText("Unnamed device", "未命名设备")
        let signal = RSSI.intValue == 127 ? localText("Signal unavailable", "无信号") : "\(RSSI.intValue) dBm"
        let item = DiscoveredDevice(id: id, name: name, detail: "Bluetooth LE  \(signal)")
        if let index = bluetoothDevices.firstIndex(where: { $0.id == id }) { bluetoothDevices[index] = item }
        else if bluetoothDevices.count < DeviceAccessPolicy.maximumResults { bluetoothDevices.append(item) }
        if bluetoothDevices.contains(where: { $0.id == id }) {
            record(DeviceObservation(id: "ble:" + id, source: "CoreBluetooth advertisement", capturedAt: Date(),
                values: RSSI.intValue == 127 ? [:] : ["signal": RSSI.doubleValue], units: ["signal": "dBm"],
                details: ["name": name, "peripheralID": id, "transport": "Bluetooth LE", "serviceUUIDs": (advertisementData[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID] ?? []).map { $0.uuidString }.joined(separator: ", "), "signalStatus": RSSI.intValue == 127 ? "unavailable" : "observed"]))
        }
    }

    func startNetwork() {
        stopNetwork()
        let ticket = networkSession.begin()
        networkDevices = []; networkResults = [:]; clearObservations("bonjour:"); scanningNetwork = true
        networkStatus = localText("Searching your local network…", "正在查找局域网设备…")
        for type in DeviceAccessPolicy.bonjourTypes {
            let browser = NWBrowser(for: .bonjour(type: type, domain: "local."), using: .tcp)
            browser.stateUpdateHandler = { [weak self] state in
                guard let self, self.networkSession.accepts(ticket) else { return }
                switch state {
                case .waiting(let error), .failed(let error):
                    self.stopNetwork(message: localText("Discovery unavailable: \(error.localizedDescription). Check Local Network access in Settings and your Wi-Fi connection.", "无法发现设备，请检查 Wi-Fi 连接以及设置中的局域网访问权限。"))
                default: break
                }
            }
            browser.browseResultsChangedHandler = { [weak self] results, _ in
                guard let self, self.networkSession.accepts(ticket) else { return }
                self.networkResults[type] = results.compactMap { result in
                    guard case let .service(name, serviceType, domain, _) = result.endpoint else { return nil }
                    return DiscoveredDevice(id: DeviceAccessPolicy.resultKey(name: name, type: serviceType, domain: domain),
                                            name: name, detail: "\(serviceType)  \(domain)", metadata: ["name":name,"serviceType":serviceType,"domain":domain])
                }.sorted { $0.id < $1.id }
                self.networkDevices = Array(self.networkResults.values.flatMap { $0 }.sorted { $0.id < $1.id }.prefix(DeviceAccessPolicy.maximumResults))
                self.clearObservations("bonjour:")
                for device in self.networkDevices {
                    self.record(DeviceObservation(id: "bonjour:" + device.id, source: "Bonjour service advertisement", capturedAt: Date(),
                        values: [:], units: [:], details: device.metadata))
                }
            }
            browsers.append(browser); browser.start(queue: .main)
        }
        timeout("network", seconds: DeviceAccessPolicy.discoverySeconds) { [weak self] in
            guard let self, self.networkSession.accepts(ticket) else { return }
            self.stopNetwork(message: localText("Search finished. Only devices advertising HTTP or MQTT appear here.", "查找完成。这里只显示广播 HTTP 或 MQTT 服务的设备。"))
        }
    }
    func stopNetwork(message: String = localText("Local network search stopped.", "已停止查找局域网设备。")) {
        networkSession.stop(); cancelTimeout("network")
        browsers.forEach { $0.cancel() }; browsers.removeAll()
        scanningNetwork = false; networkStatus = message
    }

    func startSensors() {
        stopSensors()
        let ticket = sensorSession.begin()
        readingSensors = true
        sensorStatus = localText("Live readings  stops automatically after 60 seconds.", "正在读取，60 秒后自动停止。")
        sensorReadings = [:]; clearObservations("sensor:")
        motion.accelerometerUpdateInterval = 0.25
        motion.gyroUpdateInterval = 0.25
        motion.magnetometerUpdateInterval = 0.25
        func vector(_ x: Double, _ y: Double, _ z: Double, _ unit: String) -> String {
            String(format: "x %.2f  y %.2f  z %.2f %@", x, y, z, unit)
        }
        sensorReadings[localText("Acceleration", "加速度")] = motion.isAccelerometerAvailable ? localText("Waiting…", "等待中…") : localText("Unavailable on this device", "此设备不支持")
        if motion.isAccelerometerAvailable {
            motion.startAccelerometerUpdates(to: .main) { [weak self] data, error in
                guard let self, self.sensorSession.accepts(ticket) else { return }
                if let data {
                    self.sensorReadings[localText("Acceleration", "加速度")] = vector(data.acceleration.x, data.acceleration.y, data.acceleration.z, "g")
                    self.record(DeviceObservation(id: "sensor:acceleration", source: "CoreMotion accelerometer", capturedAt: Date(), values: ["x":data.acceleration.x,"y":data.acceleration.y,"z":data.acceleration.z,"sensorTimestamp":data.timestamp], units: ["x":"g","y":"g","z":"g","sensorTimestamp":"s since boot"], details: [:]))
                }
                else if error != nil { self.sensorReadings[localText("Acceleration", "加速度")] = localText("Reading unavailable", "无法获取读数") }
            }
        }
        sensorReadings[localText("Rotation", "旋转")] = motion.isGyroAvailable ? localText("Waiting…", "等待中…") : localText("Unavailable on this device", "此设备不支持")
        if motion.isGyroAvailable {
            motion.startGyroUpdates(to: .main) { [weak self] data, error in
                guard let self, self.sensorSession.accepts(ticket) else { return }
                if let data {
                    self.sensorReadings[localText("Rotation", "旋转")] = vector(data.rotationRate.x, data.rotationRate.y, data.rotationRate.z, "rad/s")
                    self.record(DeviceObservation(id: "sensor:rotation", source: "CoreMotion gyroscope", capturedAt: Date(), values: ["x":data.rotationRate.x,"y":data.rotationRate.y,"z":data.rotationRate.z,"sensorTimestamp":data.timestamp], units: ["x":"rad/s","y":"rad/s","z":"rad/s","sensorTimestamp":"s since boot"], details: [:]))
                }
                else if error != nil { self.sensorReadings[localText("Rotation", "旋转")] = localText("Reading unavailable", "无法获取读数") }
            }
        }
        sensorReadings[localText("Magnetic field", "磁场")] = motion.isMagnetometerAvailable ? localText("Waiting…", "等待中…") : localText("Unavailable on this device", "此设备不支持")
        if motion.isMagnetometerAvailable {
            motion.startMagnetometerUpdates(to: .main) { [weak self] data, error in
                guard let self, self.sensorSession.accepts(ticket) else { return }
                if let data {
                    self.sensorReadings[localText("Magnetic field", "磁场")] = vector(data.magneticField.x, data.magneticField.y, data.magneticField.z, "µT")
                    self.record(DeviceObservation(id: "sensor:magnetic", source: "CoreMotion magnetometer", capturedAt: Date(), values: ["x":data.magneticField.x,"y":data.magneticField.y,"z":data.magneticField.z,"sensorTimestamp":data.timestamp], units: ["x":"µT","y":"µT","z":"µT","sensorTimestamp":"s since boot"], details: [:]))
                }
                else if error != nil { self.sensorReadings[localText("Magnetic field", "磁场")] = localText("Reading unavailable", "无法获取读数") }
            }
        }
        sensorReadings[localText("Pressure / altitude", "气压与高度")] = CMAltimeter.isRelativeAltitudeAvailable() ? localText("Waiting…", "等待中…") : localText("Unavailable on this device", "此设备不支持")
        if CMAltimeter.isRelativeAltitudeAvailable() {
            if CMAltimeter.authorizationStatus() == .denied || CMAltimeter.authorizationStatus() == .restricted {
                sensorReadings[localText("Pressure / altitude", "气压与高度")] = localText("Motion access denied. Check Settings.", "无法访问运动数据，请检查权限设置。")
            } else {
                altimeter.startRelativeAltitudeUpdates(to: .main) { [weak self] data, error in
                    guard let self, self.sensorSession.accepts(ticket) else { return }
                    if let data {
                        self.record(DeviceObservation(id: "sensor:altimeter", source: "CoreMotion altimeter", capturedAt: Date(), values: ["pressure":data.pressure.doubleValue,"relativeAltitude":data.relativeAltitude.doubleValue,"sensorTimestamp":data.timestamp], units: ["pressure":"kPa","relativeAltitude":"m","sensorTimestamp":"s since boot"], details: [:]))
                        self.sensorReadings[localText("Pressure / altitude", "气压与高度")] = String(format: localText("%.2f kPa  %+.2f m relative", "%.2f kPa  相对高度 %+.2f 米"), data.pressure.doubleValue, data.relativeAltitude.doubleValue)
                    } else if error != nil { self.sensorReadings[localText("Pressure / altitude", "气压与高度")] = localText("Reading unavailable. Check Motion access in Settings.", "无法获取读数，请在设置中检查运动数据权限。") }
                }
            }
        }
        timeout("sensors", seconds: DeviceAccessPolicy.sensorSeconds) { [weak self] in
            guard let self, self.sensorSession.accepts(ticket) else { return }
            self.stopSensors(message: localText("Readings paused. Tap Start to read again.", "已暂停，请点开始读取以继续。"))
        }
    }
    func stopSensors(message: String = localText("Sensor readings stopped.", "已停止读取传感器。")) {
        sensorSession.stop(); cancelTimeout("sensors")
        motion.stopAccelerometerUpdates(); motion.stopGyroUpdates(); motion.stopMagnetometerUpdates()
        altimeter.stopRelativeAltitudeUpdates(); readingSensors = false; sensorStatus = message
    }

    func requestLocation() {
        stopLocation(); clearObservations("location:")
        guard CLLocationManager.locationServicesEnabled() else { locationStatus = localText("Location Services are off. Enable them in Settings.", "定位服务已关闭，请在设置中打开。"); return }
        _ = locationSession.begin(); locating = true
        locationStatus = localText("Waiting for a current location…", "正在获取当前位置…")
        locationManager = CLLocationManager(); locationManager?.delegate = self
        locationManager?.desiredAccuracy = kCLLocationAccuracyHundredMeters
        continueLocation()
    }
    private func continueLocation() {
        guard locating, let manager = locationManager else { return }
        switch manager.authorizationStatus {
        case .notDetermined: manager.requestWhenInUseAuthorization()
        case .authorizedWhenInUse, .authorizedAlways:
            guard let ticket = locationSession.startAuthorizedOperation() else { return }
            manager.requestLocation()
            timeout("location", seconds: DeviceAccessPolicy.locationSeconds) { [weak self] in
                guard let self, self.locationSession.accepts(ticket) else { return }
                self.stopLocation(message: localText("No current location received. You can try again.", "没有获取到当前位置，请重试。"))
            }
        case .denied, .restricted: stopLocation(message: localText("Location access is denied. Enable While Using the App in Settings.", "无法读取位置，请在设置中允许使用应用期间访问位置。"))
        @unknown default: stopLocation(message: localText("Location access is unavailable.", "无法访问位置。"))
        }
    }
    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        guard manager === locationManager else { return }; continueLocation()
    }
    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        guard manager === locationManager, locating, locationSession.id != nil, let location = locations.last,
              DeviceAccessPolicy.acceptsLocation(timestamp: location.timestamp, accuracy: location.horizontalAccuracy) else { return }
        record(DeviceObservation(id: "location:fix", source: "CoreLocation current fix", capturedAt: location.timestamp,
            values: ["latitude":location.coordinate.latitude,"longitude":location.coordinate.longitude,"horizontalAccuracy":location.horizontalAccuracy],
            units: ["latitude":"degrees","longitude":"degrees","horizontalAccuracy":"m"], details: [:]))
        stopLocation(message: String(format: "%.5f, %.5f  ±%.0f m", location.coordinate.latitude, location.coordinate.longitude, location.horizontalAccuracy))
    }
    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        guard manager === locationManager, locating else { return }
        stopLocation(message: localText("Location unavailable. Check access in Settings and try again.", "无法获取位置，请检查设置中的定位权限后重试。"))
    }
    func stopLocation(message: String = localText("Location request stopped.", "已停止获取位置。")) {
        locationSession.stop(); cancelTimeout("location")
        locationManager?.stopUpdatingLocation(); locationManager?.delegate = nil; locationManager = nil
        locating = false; locationStatus = message
    }
    func stopAll() {
        stopBluetooth(); stopNetwork(); stopSensors(); stopLocation()
        // Do not retain nearby identifiers or location after leaving this screen.
        bluetoothDevices = []; networkDevices = []; networkResults = [:]; sensorReadings = [:]; observations = [:]
    }
}
