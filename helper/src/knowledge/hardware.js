/**
 * Hardware knowledge: what you can build, plus real fixes for the
 * failures that stop a project from working.
 * topic groups: raspberry-pi | arduino | electronics | hardware-general
 */
export const hardwareEntries = [
  // --- Raspberry Pi -------------------------------------------------------
  {
    id: 'hw_pi_projects',
    domain: 'coding',
    kind: 'hardware',
    topic: 'raspberry-pi',
    title: 'What you can build with a Raspberry Pi',
    summary:
      'A small Linux computer that runs from an SD card. The usual first builds: network-wide ad blocking (Pi-hole), a file server/NAS, a media centre (Kodi/Jellyfin), a Home Assistant bridge, a retro-gaming cabinet (RetroPie), a time-lapse or security camera, or a three-node Kubernetes cluster.',
    fix:
      'Pick one job and finish it before adding a second: flash the card with Raspberry Pi Imager, enable SSH at flash time, then install that one thing. Breadboard the software first — a Pi that only does one job well is a Pi you will keep using.',
    keywords: ['raspberry pi', 'project', 'pihole', 'pi-hole', 'nas', 'home server', 'home assistant', 'retropie', 'media centre', 'cluster'],
  },
  {
    id: 'hw_pi_boot',
    domain: 'coding',
    kind: 'hardware',
    topic: 'raspberry-pi',
    title: 'Raspberry Pi will not boot (no display, blinking power LED)',
    symptom: 'Power LED blinks in a pattern, the display stays black, and nothing appears over HDMI or SSH.',
    cause:
      'A corrupt or incompletely flashed SD card, an image flashed without the boot files for that model, a card that is too slow or failing, or a power supply that cannot deliver steady current.',
    fix:
      'Re-flash with the official Imager (it writes and verifies the image), use a genuine high-quality card (8 GB+, Class A1), try a different card, and use a genuine 5 V supply rated 3 A (2.5 A for older models). For headless setups, pre-enable SSH and set the username in the Imager.',
    keywords: ['raspberry pi', 'boot', 'no display', 'black screen', 'blinking', 'sd card', 'imager', 'flash'],
  },
  {
    id: 'hw_pi_power',
    domain: 'coding',
    kind: 'hardware',
    topic: 'raspberry-pi',
    title: 'Undervoltage: lightning-bolt icon, crashes, random reboots',
    symptom: 'A rainbow lightning bolt appears in the corner, the board throttles, or it reboots under load.',
    cause:
      'The PSU cannot supply enough current, a long/thin USB cable drops voltage, or peripherals (hard drives, LEDs, HATs) are drawing power from the Pi itself.',
    fix:
      'Use the official 5 V/3 A supply and a short, thick cable; power USB devices through a powered hub; check the flag with `vcgencmd get_throttled` (bit 0 set means it happened). If the supply is fine, suspect a failing card or a marginal cable.',
    keywords: ['raspberry pi', 'undervoltage', 'lightning bolt', 'power', 'reboot', 'crash', 'throttle', 'psu', 'vcgencmd'],
  },
  {
    id: 'hw_pi_temp',
    domain: 'coding',
    kind: 'hardware',
    topic: 'raspberry-pi',
    title: 'Pi runs hot and throttles (or feels sluggish)',
    symptom: '`vcgencmd measure_temp` shows 80 °C+ and performance drops after a few minutes.',
    cause:
      'Sustained CPU load with no heatsink or airflow, an enclosed case, or ambient heat — Pi 4/5 throttle at 80 °C by design.',
    fix:
      'Add a heatsink and a small fan, move it out of a closed box, and lighten the load (swap a full desktop environment for a headless setup, or pin heavy jobs to cooler hours). Confirm with `vcgencmd measure_temp` before and after.',
    keywords: ['raspberry pi', 'temperature', 'throttle', 'hot', 'overheat', 'heatsink', 'fan', 'slow'],
  },
  {
    id: 'hw_pi_ssh',
    domain: 'coding',
    kind: 'hardware',
    topic: 'raspberry-pi',
    title: 'SSH permission denied or “host key verification failed”',
    symptom: '`ssh pi@raspberrypi.local` rejects the password, or the host key changed and Git/SSH refuses to connect.',
    cause:
      'Modern Raspberry Pi OS has no default user (you set it at flash time), the hostname/IP changed after a re-image, or an old known_hosts entry still points at the previous card.',
    fix:
      'Re-check the username and password you set in the Imager; if the board was re-imaged, run `ssh-keygen -R raspberrypi.local` (and for the IP) to clear the stale key. For repeated failures, boot with a monitor and run `sudo raspi-config` to re-enable SSH.',
    keywords: ['raspberry pi', 'ssh', 'permission denied', 'host key', 'password', 'raspberrypi.local', 'raspi-config'],
  },
  {
    id: 'hw_pi_network',
    domain: 'coding',
    kind: 'hardware',
    topic: 'raspberry-pi',
    title: 'Cannot reach the Pi over the network',
    symptom: 'The hostname stops resolving, SSH times out, or the address changed overnight.',
    cause:
      'mDNS resolution failing across subnets or with aggressive routers, DHCP giving the Pi a new lease, WiFi credentials saved for the old network, or the board booted without bringing the interface up.',
    fix:
      'Ping the IP directly (`arp -a` or your router’s client list to find it), reserve a DHCP lease for the Pi, and use `avahi-resolve`/`.local` only on the same subnet. If it never appears, plug in a monitor and check `ip a` and `wpa_cli status`.',
    keywords: ['raspberry pi', 'network', 'hostname', 'mdns', 'ip address', 'dhcp', 'wifi', 'unreachable', 'ping'],
  },

  // --- Arduino -----------------------------------------------------------
  {
    id: 'hw_ard_projects',
    domain: 'coding',
    kind: 'hardware',
    topic: 'arduino',
    title: 'What you can build with an Arduino',
    summary:
      'A microcontroller that runs your sketch in a loop with no operating system. Typical builds: a robot or line-follower, a climate data logger, relay-controlled lighting or appliances, LED matrices and light art, MIDI controllers, plant-watering rigs, and sensor nodes reporting over serial or radio.',
    fix:
      'Start with the built-in examples (File → Examples): Blink, then SerialRead, then one sensor. Wire one new component at a time and verify it in the Serial Monitor before writing the next ten lines of code.',
    keywords: ['arduino', 'project', 'sketch', 'robot', 'data logger', 'relay', 'led matrix', 'midi', 'sensor node'],
  },
  {
    id: 'hw_ard_upload',
    domain: 'coding',
    kind: 'hardware',
    topic: 'arduino',
    title: 'Upload fails: avrdude stk500_recv() programmer is not responding',
    symptom: 'The IDE reports `stk500_recv(): programmer is not responding` or `not in sync: resp=0x00` while uploading.',
    cause:
      'Wrong board or port selected, a charge-only USB cable, a missing CH340/FTDI driver, the board stuck without a bootloader, or another program (Serial Monitor, another IDE) holding the port.',
    fix:
      'Close the Serial Monitor, select the exact Board and Port under Tools, use a known-good data cable in a direct USB port (not an unpowered hub), install the driver for your board’s chip, and press the reset button just as the upload starts — or double-tap reset to enter the bootloader.',
    keywords: ['arduino', 'avrdude', 'stk500', 'upload', 'not responding', 'bootloader', 'driver', 'com port', 'ch340'],
  },
  {
    id: 'hw_ard_serial',
    domain: 'coding',
    kind: 'hardware',
    topic: 'arduino',
    title: 'Serial monitor is blank or shows garbage characters',
    symptom: 'The sketch uploads fine but the monitor shows nothing, or unreadable symbols.',
    cause:
      'The baud rate in the monitor does not match `Serial.begin(...)`, `Serial.begin` was never called, the board resets every time the port opens, or line endings are set to something the sketch does not expect.',
    fix:
      'Match the baud rate exactly (9600 or 115200 are the usual suspects), add `Serial.begin(9600);` in `setup()`, and print a banner immediately so you can see the reset. If output stops mid-stream, check the board is powered and the sketch is not blocking in `delay()`.',
    keywords: ['arduino', 'serial monitor', 'garbage', 'baud', 'no output', 'blank', 'serial.begin', 'baud rate'],
  },

  // --- Electronics & GPIO ------------------------------------------------
  {
    id: 'hw_led',
    domain: 'coding',
    kind: 'hardware',
    topic: 'electronics',
    title: 'LED does not light up',
    symptom: 'The LED stays dark when the pin goes HIGH, or only glows faintly.',
    cause:
      'LED inserted backwards (long leg = anode), the wrong pin in the code, no current-limiting resistor, a floating/unpowered breadboard rail, or the pin never set to OUTPUT.',
    fix:
      'Orient the long leg toward the signal side, put a 220 Ω–1 kΩ resistor in series, verify with `pinMode(LED_PIN, OUTPUT); digitalWrite(LED_PIN, HIGH);`, and check the breadboard power rails are actually connected. Swap the LED — they die, especially without a resistor.',
    keywords: ['led', 'gpio', 'not lighting', 'resistor', 'polarity', 'breadboard', 'pinmode', 'digitalwrite'],
  },
  {
    id: 'hw_i2c',
    domain: 'coding',
    kind: 'hardware',
    topic: 'electronics',
    title: 'I2C sensor returns garbage or no response',
    symptom: 'Readings are nonsense, `0xFF`, or the device does not appear on the bus.',
    cause:
      'Wrong I2C address (many boards default to 0x76 or 0x77), missing pull-up resistors, loose jumper wires, no common ground, or a voltage mismatch between sensor and board.',
    fix:
      'Run a bus scan first (an Arduino I2C scanner sketch, or `i2c detect -y 1` on a Pi) and use the address it reports. Add 4.7 kΩ pull-ups from SDA and SCL to the logic voltage if the module has none, seat the jumpers fully, and tie the grounds together.',
    keywords: ['i2c', 'sensor', 'garbage', '0x76', '0x77', 'pull-up', 'sda', 'scl', 'scan', 'address'],
  },
  {
    id: 'hw_levels',
    domain: 'coding',
    kind: 'hardware',
    topic: 'electronics',
    title: '5 V vs 3.3 V — fried pins and unreliable logic',
    symptom: 'A board dies after wiring a sensor, or readings flicker between correct and nonsense.',
    cause:
      'Driving a 5 V signal into a 3.3 V-only input (Raspberry Pi GPIO is not 5 V tolerant), or powering a 5 V sensor while its data lines sit above the logic threshold.',
    fix:
      'Power 3.3 V boards at 3.3 V, and step signals down with a level shifter or a simple two-resistor voltage divider. Step 3.3 V outputs up only when the receiving side really needs 5 V. Never feed 5 V into a Pi GPIO pin — that is how pins die permanently.',
    keywords: ['3.3v', '5v', 'level shifter', 'voltage divider', 'logic level', 'fried', 'gpio damage', 'tolerant'],
  },
  {
    id: 'hw_motor_drive',
    domain: 'coding',
    kind: 'hardware',
    topic: 'electronics',
    title: 'Driving motors, relays, and LEDs strips from a GPIO pin',
    symptom: 'The board resets when a motor starts, a pin gets hot, or a relay chatters.',
    cause:
      'GPIO pins source only ~10–20 mA; motors and relay coils need far more, and their collapsing magnetic field sends a voltage spike back into the supply.',
    fix:
      'Switch the load with a transistor or logic-level MOSFET (plus a flyback diode across the motor), use a relay module with its own supply for mains loads, and give motors their own power supply with the grounds tied together. Never power a motor directly from a GPIO pin.',
    keywords: ['motor', 'relay', 'mosfet', 'transistor', 'flyback diode', 'current', 'gpio', 'power supply', 'pwm'],
  },
  {
    id: 'hw_protocols',
    domain: 'coding',
    kind: 'hardware',
    topic: 'electronics',
    title: 'Choosing between I2C, SPI, and UART',
    summary:
      'I2C: two wires, many devices, slower (~100–400 kHz), needs pull-ups, great for sensors. SPI: four wires, fastest, one device per chip-select, no pull-ups, good for displays. UART: two crossed wires, point-to-point, simplest for GPS, Bluetooth, and talking between two boards.',
    fix:
      'Pick by what you are connecting: several slow sensors → I2C; a screen or SD card → SPI; one device or a link to a PC → UART. When a bus misbehaves, swap to the simplest protocol that fits and confirm the wiring before blaming the code.',
    keywords: ['i2c', 'spi', 'uart', 'serial', 'protocol', 'wiring', 'which bus', 'chip select', 'baud'],
  },

  // --- General hardware --------------------------------------------------
  {
    id: 'hw_usb',
    domain: 'coding',
    kind: 'hardware',
    topic: 'hardware-general',
    title: 'USB device not recognized',
    symptom: 'The OS reports an unknown device, the port does nothing, or the device disconnects repeatedly.',
    cause:
      'A charge-only cable, a dead or under-powered port, a missing driver, too many devices on one bus, or a device that needs more current than the port supplies.',
    fix:
      'Try a known data cable and a different port first; on Linux read `dmesg | tail` for the actual error, on Windows check Device Manager for a yellow triangle. Move the device to a powered hub, and reinstall the driver if the OS names the device but cannot start it.',
    keywords: ['usb', 'not recognized', 'device', 'driver', 'cable', 'port', 'hub', 'dmesg', 'disconnect'],
  },
  {
    id: 'hw_serial_permission',
    domain: 'coding',
    kind: 'hardware',
    topic: 'hardware-general',
    title: 'Permission denied opening /dev/ttyUSB0 or COM port',
    symptom: 'The program fails to open the serial port even though the device is plugged in.',
    cause:
      'Another program (Serial Monitor, a previous script) still holds the port, the user is not in the `dialout` group on Linux, or the OS installed the wrong driver for the adapter.',
    fix:
      'Close every other program using the port, then on Linux run `sudo usermod -aG dialout $USER` and log out/in (check with `groups`). If the device node never appears, look at `dmesg` after plugging it in to confirm the adapter was detected at all.',
    keywords: ['serial', 'permission denied', 'ttyusb', 'com port', 'dialout', 'device busy', 'port in use'],
  },
  {
    id: 'hw_breadboard',
    domain: 'coding',
    kind: 'hardware',
    topic: 'hardware-general',
    title: 'Breadboard connections keep failing',
    symptom: 'The circuit works only when you press on a wire, or stops when the board is moved.',
    cause:
      'Stranded wire that does not seat in the contacts, wires stripped too long or too short, the two power rails not linked across the board, or a component leg bent under the board instead of into the hole.',
    fix:
      'Use solid-core jumper wire cut to length with the ends stripped ~6 mm and pushed fully in; link the red/blue rails on both sides of the board; keep the leads short and flat. If a contact goes intermittent, move to a fresh row — breadboard contacts wear out.',
    keywords: ['breadboard', 'loose', 'connection', 'intermittent', 'jumper wire', 'contact', 'circuit', 'rails'],
  },
  {
    id: 'hw_noisy_readings',
    domain: 'coding',
    kind: 'hardware',
    topic: 'hardware-general',
    title: 'Jumpy or drifting sensor readings',
    symptom: 'Analog values bounce by tens of counts for no reason, or drift with temperature and time.',
    cause:
      'Long unshielded leads acting as antennas, no decoupling capacitor, a shared ground carrying motor current, a reference voltage that moves with supply load, or reading faster than the sensor settles.',
    fix:
      'Average in software (take 10 readings and discard the extremes), add a 100 nF capacitor across the sensor’s supply, keep leads short and twisted, and separate analog wiring from motors and switching supplies. For real precision, use an external ADC with its own stable reference.',
    keywords: ['sensor', 'noisy', 'jumpy', 'drift', 'analog', 'reading', 'unstable', 'capacitor', 'average', 'adc'],
  },
];
