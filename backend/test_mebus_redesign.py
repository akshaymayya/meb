import io
import os
import sys
import unittest
import uuid
from fastapi.testclient import TestClient

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from main import app  # noqa: E402


class TestMebusRedesign(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.client = TestClient(app)

    def _login(self, email: str) -> str:
        r = self.client.post("/api/auth/login", json={"email": email, "password": "demo123"})
        self.assertEqual(r.status_code, 200, r.text)
        return r.json()["access_token"]

    def test_01_vertical_vehicle_isolation_and_detailed_registration(self):
        tok = self._login("owner@sugamademo.in")
        headers = {"Authorization": f"Bearer {tok}"}

        # Bus vertical list should only include bus vehicles
        bus_res = self.client.get("/api/vehicles?vertical=bus", headers=headers)
        self.assertEqual(bus_res.status_code, 200)
        bus_plates = {v["plate_number"] for v in bus_res.json()}
        self.assertTrue(len(bus_plates) >= 1)

        unique_plate = f"KA-19-TR-{uuid.uuid4().hex[:4].upper()}"
        # Register a detailed Parcel Truck
        payload = {
            "operational_vertical": "parcel",
            "plate_number": unique_plate,
            "vehicle_category": "Closed-body truck",
            "type": "Closed-body truck",
            "vehicle_usage": "Branch-to-branch parcel freight",
            "rto_state": "Karnataka",
            "manufacturer": "Tata Motors",
            "chassis_manufacturer": "Tata",
            "body_manufacturer": "Kundapura Body Works",
            "chassis_number": "MAT4481123456",
            "fuel_type": "Diesel",
            "gross_weight_kg": 16200,
            "payload_capacity_kg": 9500,
            "axle_count": 2,
            "insurance_provider": "New India Assurance",
            "insurance_policy_number": "NIA-2026-9001",
            "insurance_expiry_date": "2027-06-30",
            "permit_type": "National Goods Permit",
            "permit_number": "NGP-KA-9001",
            "permit_expiry_date": "2028-01-15",
            "documents": [],
        }
        reg = self.client.post("/api/vehicles/register", json=payload, headers=headers)
        self.assertEqual(reg.status_code, 200, reg.text)
        created = reg.json()
        self.assertEqual(created["operational_vertical"], "parcel")
        self.assertEqual(created["payload_capacity_kg"], 9500)

        # Verify it appears in parcel fleet and NOT in bus fleet
        parcel_list = self.client.get("/api/vehicles?vertical=parcel", headers=headers).json()
        self.assertIn(unique_plate, {v["plate_number"] for v in parcel_list})

        bus_list_after = self.client.get("/api/vehicles?vertical=bus", headers=headers).json()
        self.assertNotIn(unique_plate, {v["plate_number"] for v in bus_list_after})

        # Verify Vehicle QR endpoint returns real SVG
        qr_res = self.client.get(f"/api/vehicles/{created['id']}/qr", headers=headers)
        self.assertEqual(qr_res.status_code, 200)
        self.assertIn("<svg", qr_res.json()["svg"])
        self.assertIn("MEBUS:VEHICLE:", qr_res.json()["qr_payload"])

    def test_02_document_intelligence_mismatch_and_expiry_detection(self):
        tok = self._login("owner@sugamademo.in")
        headers = {"Authorization": f"Bearer {tok}"}

        # Upload a text/document file containing a mismatched reg number and expired date
        doc_bytes = (
            b"INSURANCE POLICY CERTIFICATE\n"
            b"Vehicle Registration No: KA-19-MN-7789\n"
            b"Policy Number: POL-7789\n"
            b"Expiry Date: 2022-01-15\n"
        )
        res = self.client.post(
            "/api/vehicles/documents/validate",
            headers=headers,
            data={"expected_reg_number": "KA-19-MN-7788", "expected_category": "Insurance certificate"},
            files={"file": ("insurance_7789.txt", io.BytesIO(doc_bytes), "text/plain")},
        )
        self.assertEqual(res.status_code, 200, res.text)
        body = res.json()
        self.assertEqual(body["extracted_reg_number"], "KA-19-MN-7789")
        self.assertEqual(body["validation_status"], "Mismatch")
        self.assertEqual(body["verification_status"], "Pending Human Confirmation")
        issue_cats = {i["category"] for i in body["issues"]}
        self.assertIn("Vehicle registration mismatch", issue_cats)
        self.assertIn("Expired document", issue_cats)

    def test_03_bulk_sequential_vehicle_registration_draft_and_error_jump(self):
        tok = self._login("owner@sugamademo.in")
        headers = {"Authorization": f"Bearer {tok}"}

        batch_res = self.client.post(
            "/api/vehicles/batches",
            json={"operational_vertical": "bus", "total_forms": 2},
            headers=headers,
        )
        self.assertEqual(batch_res.status_code, 200, batch_res.text)
        batch_id = batch_res.json()["batch"]["id"]

        # Form 1 valid, Form 2 invalid (missing plate_number)
        f1 = self.client.put(
            f"/api/vehicles/batches/{batch_id}/forms/1",
            json={
                "payload": {
                    "operational_vertical": "bus",
                    "plate_number": f"KA-19-BK-{uuid.uuid4().hex[:4].upper()}",
                    "vehicle_category": "Sleeper AC",
                    "type": "Sleeper AC",
                    "seater_count": 32,
                },
                "save_draft": False,
            },
            headers=headers,
        )
        self.assertEqual(f1.status_code, 200)

        f2 = self.client.put(
            f"/api/vehicles/batches/{batch_id}/forms/2",
            json={
                "payload": {
                    "operational_vertical": "bus",
                    "plate_number": "",
                    "vehicle_category": "AC Seater",
                },
                "save_draft": True,
            },
            headers=headers,
        )
        self.assertEqual(f2.status_code, 200)

        # Resume batch check
        detail = self.client.get(f"/api/vehicles/batches/{batch_id}", headers=headers).json()
        self.assertEqual(len(detail["forms"]), 2)

        # Submit batch -> validation fails cleanly with actionable per-form error for form 2
        sub = self.client.post(f"/api/vehicles/batches/{batch_id}/submit", headers=headers)
        self.assertEqual(sub.status_code, 200, sub.text)
        sub_json = sub.json()
        self.assertFalse(sub_json["submitted"])
        self.assertEqual(sub_json["status"], "Validation Failed")
        self.assertEqual(sub_json["form_errors"][0]["form_number"], 2)

    def test_04_inventory_movements_and_parcel_qr_svg(self):
        tok = self._login("owner@sugamademo.in")
        headers = {"Authorization": f"Bearer {tok}"}

        # Create and receive a stock transfer to generate stock_movements
        tr = self.client.post(
            "/api/inventory/transfers",
            json={
                "part_id": "PRT-1",
                "from_branch_id": "BR-003",
                "to_branch_id": "BR-002",
                "quantity": 1,
                "notes": "Audit movement test",
            },
            headers=headers,
        )
        self.assertEqual(tr.status_code, 200, tr.text)
        tr_id = tr.json()["id"]

        rec = self.client.patch(
            f"/api/inventory/transfers/{tr_id}/status",
            json={"status": "Received"},
            headers=headers,
        )
        self.assertEqual(rec.status_code, 200, rec.text)

        # Transfer back so BR-003 stock remains net-unchanged for other test suites
        tr_back = self.client.post(
            "/api/inventory/transfers",
            json={
                "part_id": "PRT-1",
                "from_branch_id": "BR-002",
                "to_branch_id": "BR-003",
                "quantity": 1,
                "notes": "Restore test balance",
            },
            headers=headers,
        )
        self.assertEqual(tr_back.status_code, 200, tr_back.text)
        self.client.patch(
            f"/api/inventory/transfers/{tr_back.json()['id']}/status",
            json={"status": "Received"},
            headers=headers,
        )

        mvs = self.client.get("/api/inventory/movements", headers=headers)
        self.assertEqual(mvs.status_code, 200)
        self.assertTrue(len(mvs.json()) >= 2)

        # Enable parcel ops & register parcel -> verify SVG QR
        self.client.post(
            "/api/tenancy/services/parcel/activate",
            json={
                "parcel_service_type": "Both",
                "parcel_branch_ids": ["BR-001", "BR-002"],
                "branch_to_branch_enabled": True,
                "doorstep_enabled": False,
                "qr_scanning_practice": "QR",
                "track_every_transfer": True,
                "responsible_department": "Parcel Desk",
            },
            headers=headers,
        )
        pcl = self.client.post(
            "/api/parcels",
            json={
                "sender_name": "Ramesh",
                "sender_phone": "9900112233",
                "receiver_name": "Suresh",
                "receiver_phone": "9900445566",
                "origin_branch_id": "BR-001",
                "destination_branch_id": "BR-002",
                "weight_kg": 4.2,
                "handling_instructions": "Fragile",
            },
            headers=headers,
        )
        self.assertEqual(pcl.status_code, 200, pcl.text)
        pcl_id = pcl.json()["id"]

        qr = self.client.get(f"/api/parcels/{pcl_id}/qr", headers=headers)
        self.assertEqual(qr.status_code, 200)
        self.assertIn("<svg", qr.json()["svg"])
        self.assertTrue(qr.json()["qr_payload"].startswith("MEBUS:PARCEL:"))

    def test_05_company_profile_aggregation_and_rbac_isolation(self):
        owner_tok = self._login("owner@sugamademo.in")
        cp_owner = self.client.get(
            "/api/company/profile", headers={"Authorization": f"Bearer {owner_tok}"}
        )
        self.assertEqual(cp_owner.status_code, 200, cp_owner.text)
        data = cp_owner.json()
        self.assertEqual(data["organisation"]["id"], "ORG-001")
        self.assertIn("bus_operations", data)
        self.assertGreater(data["bus_operations"]["registered_buses"], 0)
        self.assertIsNotNone(data["financial_overview"])

        # Ground staff cannot see sensitive financial totals
        ground_tok = self._login("ground@sugamademo.in")
        cp_ground = self.client.get(
            "/api/company/profile", headers={"Authorization": f"Bearer {ground_tok}"}
        )
        self.assertEqual(cp_ground.status_code, 200)
        self.assertIsNone(cp_ground.json()["financial_overview"])

        # Ground staff cannot register a vehicle (403)
        denied = self.client.post(
            "/api/vehicles/register",
            json={"operational_vertical": "bus", "plate_number": "KA-19-DENY-1"},
            headers={"Authorization": f"Bearer {ground_tok}"},
        )
        self.assertEqual(denied.status_code, 403)


if __name__ == "__main__":
    unittest.main()
