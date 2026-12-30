include!(concat!(env!("OUT_DIR"), "/device_registry_gen.rs"));

impl FeatureSafety {
    pub fn can_write(self, allow_experimental: bool) -> bool {
        match self {
            FeatureSafety::Verified => true,
            FeatureSafety::Experimental => allow_experimental,
            FeatureSafety::Readonly => false,
        }
    }
}

impl StaticDeviceSpec {
    pub fn can_write_dpi(&self, allow_experimental: bool) -> bool {
        self.is_mouse
            && self.supports_dpi
            && self.max_dpi > 0
            && self.dpi_safety.can_write(allow_experimental)
    }

    pub fn clamp_dpi(&self, dpi: u16) -> u16 {
        let lo = self.min_dpi.max(100);
        let hi = self.max_dpi.max(lo);
        dpi.clamp(lo, hi)
    }

    pub fn can_write_polling_v2(&self, allow_experimental: bool) -> bool {
        self.is_mouse
            && self.supports_polling_v2
            && self.polling_v2_safety.can_write(allow_experimental)
    }

    pub fn can_write_polling_v1(&self, allow_experimental: bool) -> bool {
        self.is_mouse
            && self.supports_polling
            && self.polling_safety.can_write(allow_experimental)
    }

    pub fn supports_mouse_battery(&self) -> bool {
        self.is_mouse && self.supports_battery
    }
}

pub const STATUS_NEW: u8 = 0x00;
pub const STATUS_BUSY: u8 = 0x01;
pub const STATUS_SUCCESS: u8 = 0x02;

pub const NOSTORE: u8 = 0x00;
#[allow(dead_code)]
pub const VARSTORE: u8 = 0x01;

pub fn build_razer_report(
    tx_id: u8,
    cmd_class: u8,
    cmd_id: u8,
    data_size: u8,
    args: &[u8],
) -> [u8; 90] {
    let mut buf = [0u8; 90];
    buf[0] = STATUS_NEW;
    buf[1] = tx_id;
    buf[5] = data_size;
    buf[6] = cmd_class;
    buf[7] = cmd_id;
    let copy_len = args.len().min(80);
    buf[8..8 + copy_len].copy_from_slice(&args[..copy_len]);

    let mut crc = 0u8;
    for &b in &buf[2..88] {
        crc ^= b;
    }
    buf[88] = crc;
    buf[89] = 0x00;
    buf
}

/// Classic Polling Rate (0x00 / 0x05) byte encoding.
pub fn encode_polling_rate_v1(hz: u16) -> Option<u8> {
    match hz {
        1000 => Some(0x01),
        500 => Some(0x02),
        250 => Some(0x04),
        125 => Some(0x08),
        _ => None,
    }
}

/// Extended 8KHz Polling Rate V2 (0x00 / 0x40) byte encoding — matches OpenRazer & TS `POLL_RATE_2_ENCODE`.
pub fn encode_polling_rate_v2(hz: u16) -> Option<u8> {
    match hz {
        8000 => Some(0x01),
        4000 => Some(0x02),
        2000 => Some(0x04),
        1000 => Some(0x08),
        500 => Some(0x10),
        250 => Some(0x20),
        125 => Some(0x40),
        _ => None,
    }
}

pub fn build_dpi_report(tx_id: u8, x: u16, y: u16, store: u8) -> [u8; 90] {
    let args = [
        store,
        ((x >> 8) & 0xff) as u8,
        (x & 0xff) as u8,
        ((y >> 8) & 0xff) as u8,
        (y & 0xff) as u8,
        0x00,
        0x00,
    ];
    build_razer_report(tx_id, 0x04, 0x05, 0x07, &args)
}

pub fn build_polling_v1_report(tx_id: u8, hz: u16) -> Option<[u8; 90]> {
    let code = encode_polling_rate_v1(hz)?;
    Some(build_razer_report(tx_id, 0x00, 0x05, 0x01, &[code]))
}

pub fn build_polling_v2_report(tx_id: u8, hz: u16, store: u8) -> Option<[u8; 90]> {
    let code = encode_polling_rate_v2(hz)?;
    Some(build_razer_report(tx_id, 0x00, 0x40, 0x02, &[store, code]))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde::Deserialize;
    use std::path::PathBuf;

    #[derive(Deserialize)]
    struct VectorFile {
        vectors: Vec<ProtocolVector>,
    }

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct ProtocolVector {
        name: String,
        kind: String,
        tx_id: u8,
        store: Option<String>,
        x: Option<u16>,
        y: Option<u16>,
        hz: Option<u16>,
        cmd_class: u8,
        cmd_id: u8,
        data_size: u8,
        args: Vec<u8>,
        expected_report_hex: String,
    }

    fn to_hex_lower(bytes: &[u8]) -> String {
        bytes.iter().map(|b| format!("{:02x}", b)).collect()
    }

    #[test]
    fn shared_protocol_vectors_match_rust_encoders() {
        let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let path = manifest_dir.join("../../../packages/core/data/protocol-vectors.json");
        let raw = std::fs::read_to_string(&path).expect("protocol-vectors.json should exist");
        let file: VectorFile = serde_json::from_str(&raw).expect("valid vectors JSON");
        assert!(file.vectors.len() >= 10);

        for v in file.vectors {
            let store_byte = match v.store.as_deref() {
                Some("varstore") => VARSTORE,
                _ => NOSTORE,
            };
            let report = match v.kind.as_str() {
                "set_dpi" => build_dpi_report(v.tx_id, v.x.unwrap(), v.y.unwrap(), store_byte),
                "set_polling_v1" => build_polling_v1_report(v.tx_id, v.hz.unwrap()).unwrap(),
                "set_polling_v2" => {
                    build_polling_v2_report(v.tx_id, v.hz.unwrap(), store_byte).unwrap()
                }
                _ => build_razer_report(v.tx_id, v.cmd_class, v.cmd_id, v.data_size, &v.args),
            };
            assert_eq!(
                to_hex_lower(&report),
                v.expected_report_hex,
                "Vector mismatch for {}",
                v.name
            );
        }
    }

    #[test]
    fn generated_device_registry_contains_viper_v2_pro() {
        let manifest_dir = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        let devices_path = manifest_dir.join("../../../packages/core/data/devices.json");
        let devices_raw =
            std::fs::read_to_string(&devices_path).expect("devices.json should exist");
        let devices_json: Vec<serde_json::Value> =
            serde_json::from_str(&devices_raw).expect("valid devices.json");
        assert!(!devices_json.is_empty());
        assert_eq!(DEVICE_SPECS.len(), devices_json.len());
        let wired = lookup_device_spec(0x1532, 0x00A5).expect("Viper V2 Pro Wired");
        assert_eq!(wired.transaction_id, 0x1F);
        assert!(!wired.wireless);

        let wireless = lookup_device_spec(0x1532, 0x00A6).expect("Viper V2 Pro Wireless");
        assert_eq!(wireless.transaction_id, 0x1F);
        assert!(wireless.wireless);
        assert!(wireless.supports_battery);
        assert_eq!(wireless.max_dpi, 30000);
        assert_eq!(wireless.clamp_dpi(35000), 30000);
        assert!(!wireless.can_write_polling_v2(false));
        assert!(!wireless.can_write_polling_v2(true));
        assert!(wireless.can_write_polling_v1(false));

        // 8KHz device should block pollingRate2 writes unless allow_experimental is true
        let viper_v4 = lookup_device_spec(0x1532, 0x00E6).expect("Viper V4 Pro Wireless");
        assert!(viper_v4.is_mouse);
        assert!(viper_v4.supports_polling_v2);
        assert!(!viper_v4.can_write_polling_v2(false));
        assert!(viper_v4.can_write_polling_v2(true));

        // Non-mouse devices (keyboards, headsets, accessories) must never accept mouse writes or mouse battery polls
        let non_mice: Vec<_> = DEVICE_SPECS.iter().filter(|d| !d.is_mouse).collect();
        assert!(!non_mice.is_empty());
        for dev in non_mice {
            assert!(!dev.can_write_dpi(true), "non-mouse {} must not accept DPI", dev.name);
            assert!(
                !dev.can_write_polling_v1(true) && !dev.can_write_polling_v2(true),
                "non-mouse {} must not accept mouse polling rate",
                dev.name
            );
            assert!(
                !dev.supports_mouse_battery(),
                "non-mouse {} must not be polled as mouse battery",
                dev.name
            );
        }
    }
}
