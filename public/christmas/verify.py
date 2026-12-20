#!/usr/bin/env python3
"""Independent offline verifier. Signed rounds use py-ecc 8.0.0. K5/K6 records also need the OpenSSL CLI."""
import argparse
import base64
import csv
from datetime import datetime, timezone
import hashlib
import json
import os
import re
import struct
import subprocess
import sys
import unicodedata
from pathlib import Path
from tempfile import TemporaryDirectory

ALGORITHM = "kurone-christmas-three-teams-v1"
COMMENTS = "kurone-christmas-comments-v2"
LIVE = "kurone-christmas-live-v3"
PUBLIC = "kurone-christmas-quicknet-v4"
TIMED = "kurone-christmas-quicknet-v5"
MIXED = "kurone-christmas-nist-quicknet-v6"
DEVICE = "kurone-christmas-device-v7"
PRACTICE = "kurone-christmas-practice-v8"
TSA_LEAF = "85f927bc07ab62cac3b44356c10efc81b2c6883fda7ab9e6d870d9d13acd05b7"
TSA_ROOT = b"""-----BEGIN CERTIFICATE-----
MIIB9zCCAXygAwIBAgIUV7f0GLDOoEzIh8LXSW80OJiUp14wCgYIKoZIzj0EAwMw
OTEVMBMGA1UEChMMc2lnc3RvcmUuZGV2MSAwHgYDVQQDExdzaWdzdG9yZS10c2Et
c2VsZnNpZ25lZDAeFw0yNTA0MDgwNjU5NDNaFw0zNTA0MDYwNjU5NDNaMDkxFTAT
BgNVBAoTDHNpZ3N0b3JlLmRldjEgMB4GA1UEAxMXc2lnc3RvcmUtdHNhLXNlbGZz
aWduZWQwdjAQBgcqhkjOPQIBBgUrgQQAIgNiAAQUQNtfRT/ou3YATa6wB/kKTe70
cfJwyRIBovMnt8RcJph/COE82uyS6FmppLLL1VBPGcPfpQPYJNXzWwi8icwhKQ6W
/Qe2h3oebBb2FHpwNJDqo+TMaC/tdfkv/ElJB72jRTBDMA4GA1UdDwEB/wQEAwIB
BjASBgNVHRMBAf8ECDAGAQH/AgEAMB0GA1UdDgQWBBSY7AHvf7tR/9SVHm+KiJhT
B4nOvzAKBggqhkjOPQQDAwNpADBmAjEAwGEGrfGZR1cen1R8/DTVMI943LssZmJR
tDp/i7SfGHmGRP6gRbuj9vOK3b67Z0QQAjEAuT2H673LQEaHTcyQSZrkp4mX7Wwk
mF+sVbkYY5mXN+RMH13KUEHHOqASaemYWK/E
-----END CERTIFICATE-----
"""
QUICKNET = "52db9ba70e0cc0f6eaf7803dd07447a1f5477735fd3f661792ba94600c84e971"
KEY = bytes.fromhex(
    "83cf0f2896adee7eb8b5f01fcad3912212c437e0073e911fb90022d3e760183c8c4b450b6a0a6c3ac6a5776a2d106451"
    "0d1fec758c921cc22b0e17e63aaf4bcb5ed66304de9cf809bd274ca73bab4af5a6e9c76a4bc09e76eae8991ef5ece45a"
)
JS_SPACE = "\u0009\u000a\u000b\u000c\u000d\u0020\u00a0\u1680\u2000\u2001\u2002\u2003" \
    "\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"


def digest(value):
    payload = json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(payload).hexdigest()


def utf16_length(text):
    return len(text.encode("utf-16-le")) // 2


def verify_v1(record, expected=""):
    if not isinstance(record, dict) or record.get("algorithm") != ALGORITHM:
        raise ValueError("Unsupported algorithm")
    names, seed = record.get("names"), record.get("seed")
    team_count, team_size = record.get("teamCount"), record.get("teamSize")
    if not isinstance(names, list) or not 3 <= len(names) <= 10000:
        raise ValueError("Expected 3 to 10000 names")
    for name in names:
        if not isinstance(name, str) or not name or utf16_length(name) > 80:
            raise ValueError("Invalid name")
        if name != unicodedata.normalize("NFC", name).strip(JS_SPACE) or re.search(r"[\x00-\x1f\x7f]", name):
            raise ValueError("Names must be normalized, trimmed, and free of control characters")
    if len(set(names)) != len(names):
        raise ValueError("Duplicate names")
    if not isinstance(seed, str) or not seed.strip(JS_SPACE) or utf16_length(seed) > 256:
        raise ValueError("Invalid seed")
    if type(team_count) is not int or team_count != 3 or "teamSize" not in record:
        raise ValueError("Expected exactly three teams and an explicit teamSize")
    if team_size is not None and (type(team_size) is not int or not 1 <= team_size <= len(names) // 3):
        raise ValueError("Invalid team size")
    count = len(names) if team_size is None else team_size * 3
    commitment = digest([ALGORITHM, names, seed, team_count, team_size])
    if commitment != record.get("commitment"):
        raise ValueError("Input commitment mismatch")
    if expected and commitment != expected.strip().lower():
        raise ValueError("Previously published commitment mismatch")
    scores = [(digest([ALGORITHM, commitment, i, name]), i, name) for i, name in enumerate(names, 1)]
    scores.sort()
    winners = [dict(rank=rank, ticket=ticket, name=name, score=score)
               for rank, (score, ticket, name) in enumerate(scores[:count], 1)]
    if "winners" in record:
        given = record["winners"]
        if not isinstance(given, list) or len(given) != count:
            raise ValueError("Winner count mismatch")
        for actual, claimed in zip(winners, given):
            if not isinstance(claimed, dict) or any(type(claimed.get(k)) is not type(v) or claimed[k] != v
                                                    for k, v in actual.items()):
                raise ValueError("Winner mismatch")
    teams = [dict(number=i + 1, name=name, members=winners[i::3])
             for i, name in enumerate(["루돌프 팀", "눈꽃 팀", "트리 팀"])]
    if ("teams" in record) != ("winners" in record):
        raise ValueError("Result records must contain both winners and teams")
    if "teams" in record:
        given = record["teams"]
        if not isinstance(given, list) or len(given) != 3:
            raise ValueError("Team count mismatch")
        for actual, claimed in zip(teams, given):
            if not isinstance(claimed, dict) or type(claimed.get("number")) is not int:
                raise ValueError("Invalid team")
            if any(claimed.get(key) != actual[key] for key in ["number", "name"]):
                raise ValueError("Team identity mismatch")
            members = claimed.get("members")
            if not isinstance(members, list) or len(members) != len(actual["members"]):
                raise ValueError("Team size mismatch")
            for member, supplied in zip(actual["members"], members):
                if not isinstance(supplied, dict) or any(type(supplied.get(k)) is not type(v) or supplied[k] != v
                                                        for k, v in member.items()):
                    raise ValueError("Team assignment mismatch")
    return dict(commitment=commitment, winners=winners, teams=teams)


def quicknet_randomness(raw, target):
    """Verify the unchained, G1 signature from the pinned quicknet network."""
    if not isinstance(raw, dict) or type(raw.get("round")) is not int or raw["round"] != target:
        raise ValueError("Wrong Quicknet round")
    if any(raw.get(k, QUICKNET) != QUICKNET for k in ("chain", "chain_hash")):
        raise ValueError("Wrong Quicknet chain")
    sig = raw.get("signature")
    if not isinstance(sig, str) or not re.fullmatch("[a-f0-9]{96}", sig):
        raise ValueError("Invalid Quicknet signature")
    try:
        from py_ecc.bls.g2_primitives import pubkey_to_G1, signature_to_G2, subgroup_check, G1_to_pubkey
        from py_ecc.bls.hash_to_curve import hash_to_G1
        from py_ecc.optimized_bls12_381 import G2, is_inf, pairing
    except ImportError as exc:
        raise ValueError("Install py-ecc for signed records: python3 -m pip install py-ecc==8.0.0") from exc

    # Quicknet uses the short signature variant, so the public key is in G2.
    encoded = bytes.fromhex(sig)
    point = pubkey_to_G1(encoded)
    key = signature_to_G2(KEY)
    if is_inf(point) or not subgroup_check(point) or G1_to_pubkey(point) != encoded:
        raise ValueError("Invalid Quicknet signature encoding")
    message = hashlib.sha256(target.to_bytes(8, "big")).digest()
    hashed = hash_to_G1(message, b"BLS_SIG_BLS12381G1_XMD:SHA-256_SSWU_RO_NUL_", hashlib.sha256)
    if pairing(G2, point) != pairing(key, hashed):
        raise ValueError("Quicknet signature mismatch")
    output = hashlib.sha256(encoded).hexdigest()
    if raw.get("randomness", output) != output:
        raise ValueError("Quicknet randomness mismatch")
    return output


NIST_ID = bytes.fromhex(
    "5b6386e6ac8a993bac8d99d6549deda44af82f2fa4a0e9c0025b6474ab0cbfca"
    "b67bfff264fda41aac003b0c9ee7fb77d2938dc0f286fb73cc8fa79864ec0c18")
NIST_KEY = base64.b64decode(
    "MIICIjANBgkqhkiG9w0BAQEFAAOCAg8AMIICCgKCAgEAygESdXMhyShfuVRwM/aD1FhSmzqqeV4kbIi1lGbDMn26"
    "82R81Fx8B8NS+FO+Sn1h9Az/Ee5oB8n6F6r4dTsUbTvGCU4x07tIh/iYTlkZnv250hyr6z+0QFKoXBgQZMX4mdcq"
    "CFI743ZMUD+Q8NDT1L3RBPlCWPD/s0qKOT2HEcDF3a5QYm63qGqyL9hgBEjXxjYGky0OXXRGRkXJIjq3/ZFJhpvz"
    "IUZ1XLz//1ndOOOV1B0VwG5ZDjvpXTr78NeMDOHkgVZiXHQ/Y7kgpMe18js1aLmknUhXi7Xn7jeaYNG1o+POjuoA"
    "B7JIgLJvST+FDwUnvp1CkcwibfFfs7Xwi52JIjS11DINYJJzhGzExr8cDjvVt7tYn6PiOSQai9+capz0qMuOtUVP"
    "e4bckgkMlk4hEtyyO22U/nAxdt1fxaud49/qGjqHC9/QBhIzWU40h2xky1IGwdH8hkPF4ugo7eLzte1mMi3GESPc"
    "elgskK3GFW0bDf4G1DrMz6Ck7F3CFrTnSMF0PppbqLuTz75yb6NQ2xwMLgp74qcgYgLHun+ay37F295OiFAZdZLp"
    "S4UZ7avXUU1eTpGwwi3e5gGRK6xxzU9FDQH2xR0qMjQBSd0/GaLPZ+hx/ocWPLXIQS/n37kKCHsEXg7AVlARZEYW"
    "2hjgBe1wF7T48YOMBDPINUcCAwEAAQ==")


def nist_at(first):
    when = ((1692803367 + (first - 1) * 3 - 90) // 60) * 60
    date = datetime.fromtimestamp(when, timezone.utc)
    if (when - 60 < datetime(2026, 10, 21, tzinfo=timezone.utc).timestamp()
            or date >= datetime(2027, 3, 21, tzinfo=timezone.utc)):
        raise ValueError("Date outside the pinned NIST certificate validity period")
    return when


def check_nist(pulse, when):
    """Reconstruct the production v2 signed message from the compact record, independently of the JS code."""
    fields = {"pulseIndex", "timeStamp", "localRandomValue", "external", "history",
              "precommitmentValue", "signatureValue", "outputValue"}
    if not isinstance(pulse, dict) or set(pulse) != fields:
        raise ValueError("Invalid NIST record")
    index = pulse["pulseIndex"]
    external = pulse["external"]
    history = pulse["history"]
    expected = datetime.fromtimestamp(when, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
    if (type(index) is not int or not 1 < index < 2**53 or pulse["timeStamp"] != expected
            or not isinstance(external, dict) or set(external) != {"sourceId", "value"}
            or not isinstance(history, list) or len(history) != 5):
        raise ValueError("NIST index, timestamp or profile mismatch")

    def binary(value, length=128):
        if not isinstance(value, str) or len(value) != length or not re.fullmatch("[A-F0-9]+", value):
            raise ValueError("Invalid NIST hexadecimal value")
        return bytes.fromhex(value)

    def field(data):
        return len(data).to_bytes(4, "big") + data

    data = b"".join((
        field(("https://beacon.nist.gov/beacon/2.0/chain/2/pulse/" + str(index)).encode("ascii")),
        field(b"2.0"), struct.pack(">II", 0, 60000), field(NIST_ID), struct.pack(">QQ", 2, index),
        field(expected.encode("ascii")), field(binary(pulse["localRandomValue"])),
        field(binary(external["sourceId"])), bytes(4), field(binary(external["value"])),
        *(field(binary(v)) for v in history), field(binary(pulse["precommitmentValue"])), bytes(4),
    ))
    sig = binary(pulse["signatureValue"], 1024)
    if hashlib.sha512(data + sig).digest() != binary(pulse["outputValue"]):
        raise ValueError("NIST output digest mismatch")
    with TemporaryDirectory() as tmp:
        (Path(tmp) / "nist.der").write_bytes(NIST_KEY)
        (Path(tmp) / "signature.bin").write_bytes(sig)
        try:
            subprocess.run(["openssl", "dgst", "-sha512", "-verify", "nist.der", "-keyform", "DER",
                            "-signature", "signature.bin"], input=data, cwd=tmp, timeout=10, check=True,
                           stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        except subprocess.SubprocessError as exc:
            raise ValueError("Invalid NIST signature") from exc


def check_mixed(raw, first, target, rank, remaining, commitment):
    if not isinstance(raw, dict):
        raise ValueError("Missing pair of sources")
    extra = raw.get("extra", [])
    if not isinstance(extra, list) or ("extra" in raw and not extra):
        raise ValueError("Invalid continuation")
    verified, inputs = [], []
    limit = (2**160 // remaining) * remaining
    for retry, item in enumerate([raw, *extra]):
        if not isinstance(item, dict):
            raise ValueError("Invalid paired pulse")
        keys = {"round", "signature", "nist", "randomness", "chain"}
        if not retry:
            keys.add("extra")
        if set(item) - keys:
            raise ValueError("Unknown field in paired pulse")
        number = target + retry * 100
        random_value = quicknet_randomness(item, number)
        pair = item.get("nist")
        if not isinstance(pair, list) or len(pair) != 2:
            raise ValueError("Two NIST records are required")
        previous, current = pair
        when = nist_at(first + retry * 100)
        check_nist(previous, when - 60)
        check_nist(current, when)
        local = bytes.fromhex(current["localRandomValue"])
        if (previous["pulseIndex"] + 1 != current["pulseIndex"] or previous["outputValue"] != current["history"][0]
                or hashlib.sha512(local).digest() != bytes.fromhex(previous["precommitmentValue"])):
            raise ValueError("NIST link or precommitment mismatch")
        inputs.append([number, random_value, previous["outputValue"], current["outputValue"]])
        verified.append(dict(chain=QUICKNET, round=number, signature=item["signature"],
                             randomness=random_value, nist=pair))
        segment = local[(rank - 1) * 20:rank * 20]
        value = int.from_bytes(bytes(a ^ b for a, b in zip(segment, bytes.fromhex(random_value))), "big")
        if value < limit:
            if retry != len(extra):
                raise ValueError("Cannot skip an admissible word")
            pulse = verified[0]
            if retry:
                pulse["extra"] = verified[1:]
            return pulse, digest([MIXED, "sources", commitment, rank, inputs]), value, retry
    raise ValueError("Missing the next scheduled pair after rejection")


def check_stamp(code, stamp, first):
    """Verify Sigstore's RFC 3161 response without using the website's implementation."""
    if not isinstance(stamp, str) or not 1 <= len(stamp) <= 5500:
        raise ValueError("Missing or invalid timestamp")
    der = base64.b64decode(stamp, validate=True)
    if base64.b64encode(der).decode("ascii") != stamp:
        raise ValueError("Invalid timestamp encoding")

    with TemporaryDirectory() as tmp:
        def openssl(*args, data=b""):
            try:
                result = subprocess.run(
                    ["openssl", *args], input=data, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                    env={**os.environ, "LC_ALL": "C"}, cwd=tmp, timeout=15, check=True,
                )
            except FileNotFoundError as exc:
                raise ValueError("Install the OpenSSL CLI to verify K5/K6 timestamps") from exc
            except subprocess.SubprocessError as exc:
                raise ValueError("Invalid Sigstore timestamp or unsupported OpenSSL CLI") from exc
            return result.stdout

        (Path(tmp) / "root.pem").write_bytes(TSA_ROOT)
        (Path(tmp) / "code.txt").write_bytes(code.encode("ascii"))
        (Path(tmp) / "stamp.tsr").write_bytes(der)
        token = openssl("ts", "-reply", "-in", "stamp.tsr", "-token_out")
        certs = openssl("pkcs7", "-inform", "DER", "-print_certs", data=token)
        blocks = re.findall(b"-----BEGIN CERTIFICATE-----(.*?)-----END CERTIFICATE-----", certs, re.S)
        if len(blocks) != 1 or hashlib.sha256(base64.b64decode(blocks[0])).hexdigest() != TSA_LEAF:
            raise ValueError("Unexpected timestamp signer")
        if openssl("ts", "-reply", "-in", "stamp.tsr", "-out", "-") != der:
            raise ValueError("Trailing data in timestamp")
        text = openssl("ts", "-reply", "-in", "stamp.tsr", "-text").decode("ascii")
        if ("Status: Granted." not in text or "Policy OID: 1.3.6.1.4.1.57264.2" not in text or
                "Hash Algorithm: sha256" not in text or "Accuracy: 0x01 seconds, unspecified millis" not in text):
            raise ValueError("Unexpected Sigstore timestamp profile")
        matched = re.search(r"Time stamp: ([A-Za-z]{3}) +(\d+) (\d+):(\d+):(\d+) (\d+) GMT", text)
        if not matched:
            raise ValueError("Unknown timestamp format")
        month = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split().index(matched[1]) + 1
        day, hour, minute, second, year = map(int, matched.groups()[1:])
        date = datetime(year, month, day, hour, minute, second, tzinfo=timezone.utc)
        issued = int(date.timestamp())
        release = nist_at(first) if code.startswith("K6.") else 1692803367 + (first - 1) * 3
        if date < datetime(2025, 7, 4, tzinfo=timezone.utc) or issued + 16 > release:
            raise ValueError("Timestamp does not precede first round by the required margin")
        openssl("ts", "-verify", "-CAfile", "root.pem", "-in", "stamp.tsr", "-data", "code.txt",
                "-attime", str(issued))
    return date.isoformat()


def parse_timed_code(text, algorithm):
    pattern = (
        r"K[56]\.([1-9][0-9]{0,9})\.(6|12|30|60|120)\."
        r"([1-9]\d{0,3}-[1-9]\d{0,3}-[1-9]\d{0,3})\.([0-9a-f]{64})"
    )
    match = re.fullmatch(pattern, text, re.ASCII) if isinstance(text, str) else None
    if not match or text.startswith("K6.") != (algorithm == MIXED):
        raise ValueError("Invalid K5/K6 code")
    first, interval = int(match[1]), int(match[2])
    quotas = list(map(int, match[3].split("-")))
    if algorithm == MIXED and quotas != [1, 1, 1]:
        raise ValueError("K6 draws one person per team")
    if sum(quotas) > 10000 or first + (sum(quotas) - 1) * (interval // 3) > 0xffffffff:
        raise ValueError("Invalid public schedule")
    return first, interval, quotas, match[4]


def setup_from_roster(ticket, path):
    """Rebuild the signed setup from a public receipt and the viewer's independent CSV."""
    fields = {"algorithm", "kind", "code", "stamp"}
    if (not isinstance(ticket, dict) or set(ticket) != fields
            or ticket["algorithm"] not in (TIMED, MIXED) or ticket["kind"] != "receipt"):
        raise ValueError("--roster requires a K5/K6 reservation receipt")
    first, interval, quotas, commitment = parse_timed_code(ticket["code"], ticket["algorithm"])
    if path.stat().st_size > 8000000:
        raise ValueError("Roster exceeds 8 MB")
    teams = {"쿠로네언니": 1, "쿠챠밍": 2, "세키오": 3, "루돌프": 1, "눈꽃": 2, "트리": 3, "1": 1, "2": 2, "3": 3}
    authors = {}
    header = None
    with path.open("r", encoding="utf-8-sig", newline="") as source:
        for line, row in enumerate(csv.reader(source, strict=True), 1):
            if not row or len(row) == 1 and not row[0].strip(JS_SPACE):
                continue
            if header is None:
                header = ["".join(col.split()) for col in row]
                if header not in (["팀", "작성자", "댓글수"], ["작성자", "댓글수"]):
                    raise ValueError("Use the UTF-8 team-example.csv or comments-example.csv header")
                continue
            if len(row) != len(header):
                raise ValueError("Wrong CSV column count at row " + str(line))
            name = unicodedata.normalize("NFC", row[-2].strip(JS_SPACE))
            count = row[-1].strip(JS_SPACE)
            if not re.fullmatch(r"[0-9]+|[0-9]{1,3}(?:,[0-9]{3})+", count):
                raise ValueError("Invalid ticket count at row " + str(line))
            number = int(count.replace(",", "").lstrip("0") or "0")
            if number < 1:
                raise ValueError("Non-positive ticket count at row " + str(line))
            suffix = []
            if len(header) == 3:
                key = re.sub(r"팀$", "", "".join(row[0].split()))
                key = re.sub(r"^\[([^\]]+)\]$", r"\1", key)
                if key not in teams:
                    raise ValueError("Unknown team at row " + str(line))
                suffix = [teams[key]]
            entry = authors.setdefault(name, [name, 0, *suffix])
            if entry[2:] != suffix:
                raise ValueError("Author in more than one team at row " + str(line))
            entry[1] += number
            if len(authors) > 10000:
                raise ValueError("Too many authors")
    entries = sorted(authors.values(), key=lambda row: row[0].encode("utf-16-be"))
    # The regular verifier below rechecks the reconstructed commitment and timestamp together.
    return dict(algorithm=ticket["algorithm"], mode="live", kind="setup", entries=entries, quotas=quotas,
                beacon=dict(chain=QUICKNET, round=first, interval=interval), commitment=commitment,
                proof=commitment, stamp=ticket["stamp"], winners=[])


def verify(record, expected="", end="", external=None):
    if not isinstance(record, dict):
        raise ValueError("Not a draw record")
    algorithm = record.get("algorithm")
    timed = algorithm in (TIMED, MIXED)
    public = timed or algorithm == PUBLIC
    live = public or algorithm in (LIVE, DEVICE, PRACTICE)
    if algorithm == PRACTICE and record.get("mode") != "demo":
        raise ValueError("Recorded practice must stay in demo mode")
    derive = external is not None
    if derive and not (public and record.get("kind") == "setup"):
        raise ValueError("Supply a v4, v5 or v6 setup file with the external beacon")
    if timed and record.get("kind") == "receipt":
        if set(record) != {"algorithm", "kind", "code", "stamp"} or end:
            raise ValueError("A receipt only verifies the timestamp of the code")
        first, step, quotas, commitment = parse_timed_code(record["code"], algorithm)
        if expected and expected.strip().lower() not in (record["code"].lower(), commitment):
            raise ValueError("Receipt code mismatch")
        signed = check_stamp(record["code"], record["stamp"], first)
        return dict(kind="receipt", code=record["code"], issued=signed, timestamp_verified=True,
                    round=first, interval=step, quotas=quotas, signature_verified=False)
    if not live and end:
        raise ValueError("This record only supports verification of the initial commitment")
    if algorithm not in (COMMENTS, LIVE, DEVICE, PRACTICE, PUBLIC, TIMED, MIXED):
        return verify_v1(record, expected)
    keys = {"algorithm", "entries", "quotas", "kind", "commitment"}
    if public:
        keys.update(["mode", "beacon", "proof", "winners"])
        if timed:
            keys.add("stamp")
    elif live:
        keys.update(["mode", "id", "challenge", "proof", "winners"])
    else:
        keys.add("seed")
    if record.get("kind") == "result" or live and record.get("kind") == "progress":
        keys.add("winners")
    elif record.get("kind") != "setup":
        raise ValueError("Unknown record kind")
    if set(record) != keys:
        raise ValueError("Missing or extra fields")
    entries, seed, quotas = record["entries"], record.get("seed"), record["quotas"]
    if not isinstance(entries, list) or not 3 <= len(entries) <= 10000:
        raise ValueError("Expected 3 to 10000 authors")
    separate = live and isinstance(entries[0], list) and len(entries[0]) == 3
    if public:
        mode = record["mode"]
        beacon = record["beacon"]
        fields = {"chain", "round", "interval"} if timed else {"chain", "round", "signature", "randomness"}
        if mode != "live" or not isinstance(beacon, dict) or set(beacon) != fields:
            raise ValueError("Invalid public event")
        target = beacon["round"]
        if beacon["chain"] != QUICKNET or type(target) is not int or not 1 <= target <= 0xffffffff:
            raise ValueError("Invalid Quicknet chain or round")
        if timed:
            interval = beacon["interval"]
            if type(interval) is not int or interval not in (6, 12, 30, 60, 120):
                raise ValueError("Invalid public interval")
        code = re.fullmatch(r"K4\.([1-9][0-9]{0,9})\.([a-f0-9]{64})", expected.strip(), re.IGNORECASE)
        if code:
            if timed or int(code[1]) != target:
                raise ValueError("Public code round mismatch")
            expected = code[2]
    elif live:
        mode, uid, challenge = record["mode"], record["id"], record["challenge"]
        if mode not in ("live", "demo") or not isinstance(uid, str) or not re.fullmatch("[0-9a-f]{64}", uid):
            raise ValueError("Invalid event or mode")
        if (not isinstance(challenge, str) or utf16_length(challenge) > 160
                or re.search(r"[\x00-\x1f\x7f]", challenge)):
            raise ValueError("Invalid public message")
    elif (not isinstance(seed, str) or not seed.strip(JS_SPACE) or utf16_length(seed) > 256
          or re.search(r"[\x00-\x1f\x7f]", seed)):
        raise ValueError("Invalid seed")
    if not isinstance(quotas, list) or len(quotas) != 3 or any(type(q) is not int or q < 1 for q in quotas):
        raise ValueError("Expected three positive quotas")
    if sum(quotas) > len(entries):
        raise ValueError("More seats than distinct authors")
    previous = b""
    rosters = [[], [], []] if separate else [[]]
    for entry in entries:
        if not isinstance(entry, list) or len(entry) != (3 if separate else 2):
            raise ValueError("Malformed author record")
        name, count = entry[:2]
        team = entry[2] if separate else 1
        if type(team) is not int or not 1 <= team <= 3:
            raise ValueError("Invalid team number")
        if not isinstance(name, str) or not name or utf16_length(name) > 80:
            raise ValueError("Invalid name")
        if (name != unicodedata.normalize("NFC", name).strip(JS_SPACE)
                or re.search(r"[\x00-\x1f\x7f\u2028-\u202e\u2066-\u2069]", name)):
            raise ValueError("Invalid name characters")
        ordered = name.encode("utf-16-be")
        if ordered <= previous:
            raise ValueError("Unsorted or duplicate name")
        previous = ordered
        if type(count) is not int or count <= 0:
            raise ValueError("Invalid comment count")
        rosters[team-1].append((name, count))
    if separate and any(len(group) < q for group, q in zip(rosters, quotas)):
        raise ValueError("More seats than distinct authors in a team")
    if sum(row[1] for row in entries) > 10000000:
        raise ValueError("More than 10 million tickets")
    if timed:
        if algorithm == MIXED and not separate:
            raise ValueError("K6 requires separate teams")
        commitment = digest([algorithm, "start", QUICKNET, target, interval, entries, quotas])
        prefix = "K6" if algorithm == MIXED else "K5"
        short = "{}.{}.{}.{}.{}".format(prefix, target, interval, "-".join(map(str, quotas)), commitment)
        parse_timed_code(short, algorithm)
        if expected.strip().lower() == short.lower():
            expected = commitment
        issued = check_stamp(short, record["stamp"], target)
    elif public:
        commitment = digest([PUBLIC, "start", QUICKNET, target, entries, quotas])
    elif live:
        commitment = digest([algorithm, "start", mode, uid, entries, quotas, challenge])
    else:
        commitment = digest([algorithm, entries, seed, quotas])
    if commitment != record["commitment"] or (expected and commitment != expected.strip().lower()):
        raise ValueError("Commitment mismatch")

    # Independently scan groups of 100 authors to identify each winning ticket.
    pools = []
    for group in rosters:
        weights = [row[1] for row in group]
        blocks = [sum(weights[i:i+100]) for i in range(0, len(weights), 100)]
        pools.append((group, weights, blocks))
    order = [i + 1 for turn in range(max(quotas)) for i, q in enumerate(quotas) if turn < q]
    winners = []
    previous = commitment
    if live:
        if not isinstance(record["winners"], list) or len(record["winners"]) > len(order):
            raise ValueError("Invalid winner count")
        announced = len(record["winners"])
        kind = "result" if announced == len(order) else "progress" if announced else "setup"
        if kind != record["kind"]:
            raise ValueError("Invalid phase")
        if not derive:
            order = order[:announced]
    if timed:
        if derive and (record["proof"] != commitment or not isinstance(external, list) or len(external) != len(order)):
            raise ValueError("Expected an intact setup and exactly one signed pulse per seat")
    elif public:
        random_value = None
        if beacon["signature"] is not None or beacon["randomness"] is not None:
            random_value = quicknet_randomness(beacon, target)
        if derive:
            if record["proof"] != commitment:
                raise ValueError("Initial proof mismatch")
            random_value = quicknet_randomness(external, target)
        if order and not random_value:
            raise ValueError("Missing signed public randomness")
    for rank, team in enumerate(order, 1):
        group, weights, blocks = pools[team-1 if separate else 0]
        remaining = sum(blocks)
        if timed:
            pulse_round = target + (rank - 1) * (interval // 3)
            if not derive and not isinstance(record["winners"][rank-1], dict):
                raise ValueError("Invalid winner at rank " + str(rank))
            raw = external[rank-1] if derive else record["winners"][rank-1].get("pulse")
            if algorithm == MIXED:
                pulse, nonce, value, retry = check_mixed(raw, target, pulse_round, rank, remaining, commitment)
                if winners and pulse["nist"] != winners[0]["pulse"]["nist"]:
                    raise ValueError("Inconsistent NIST records across teams")
            else:
                random_value = quicknet_randomness(raw, pulse_round)
                pulse = dict(chain=QUICKNET, round=pulse_round, signature=raw["signature"], randomness=random_value)
                nonce = digest([TIMED, "nonce", commitment, rank, pulse_round, random_value])
        elif public:
            nonce = digest([PUBLIC, "nonce", commitment, random_value, rank])
        elif live:
            claim = record["winners"][rank-1]
            nonce = claim.get("nonce") if isinstance(claim, dict) else None
            if not isinstance(nonce, str) or not re.fullmatch("[a-f0-9]{64}", nonce):
                raise ValueError("Invalid random value at rank " + str(rank))
        if live:
            lock = digest([algorithm, "lock", previous, rank, team, nonce])
        if algorithm in (DEVICE, PRACTICE):
            value, retry = int(nonce, 16), 0
            if value >= (2**256 // remaining) * remaining:
                raise ValueError("Device word outside the accepted range")
        elif algorithm != MIXED:
            retry = 0
            while True:
                parts = [algorithm, "ball", previous, rank, team, remaining, nonce, retry] if live else [
                    algorithm, commitment, rank, retry]
                value = int(digest(parts)[:12], 16)
                if value < (2**48 // remaining) * remaining:
                    break
                retry += 1
        index = block = 0
        offset = value % remaining
        ball = offset + 1
        while offset >= blocks[block]:
            offset -= blocks[block]
            block += 1
        index = 100 * block
        while offset >= weights[index]:
            offset -= weights[index]
            index += 1
        name, tickets = group[index]
        winner = dict(rank=rank, team=team, name=name, tickets=tickets, ball=ball, remaining=remaining)
        if live:
            proof = digest([
                algorithm, "proof", previous, rank, team, lock, nonce, remaining, retry, ball, name, tickets
            ])
            winner.update(previous=previous, nonce=nonce, lock=lock, retry=retry, proof=proof)
            if timed:
                winner.update(pulse=pulse)
            previous = proof
        winners.append(winner)
        weights[index] = 0
        blocks[block] -= tickets
    if not derive and (live or record["kind"] == "result"):
        given = record["winners"]
        if not isinstance(given, list) or len(given) != len(winners):
            raise ValueError("Winner count mismatch")
        for actual, claimed in zip(winners, given):
            if actual != claimed or any(type(claimed[k]) is not type(v) for k, v in actual.items()):
                raise ValueError("Winner, ticket, order or team mismatch at rank " + str(actual["rank"]))
    teams = [dict(number=i, name=name, members=[w for w in winners if w["team"] == i])
             for i, name in enumerate(["쿠로네 언니", "쿠챠밍", "세키오"], 1)]
    result = dict(kind=record["kind"], commitment=commitment, winners=winners, teams=teams)
    if live:
        if (not derive and record["proof"] != previous) or (end and previous != end.strip().lower()):
            raise ValueError("Final proof mismatch")
        result.update(proof=previous, mode=mode)
    if public:
        result.update(round=target, signature_verified=bool(order) if timed else bool(random_value))
        if timed:
            result.update(timestamp_verified=True, issued=issued, interval=interval, signed_count=len(order))
            if algorithm == MIXED and winners:
                result.update(nist_verified=True, nist_time=winners[0]["pulse"]["nist"][1]["timeStamp"])
        if derive:
            result.update(kind="derived")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("record", type=Path, help="Downloaded setup, progress, result or K5/K6 receipt JSON")
    parser.add_argument("--roster", type=Path, help="Reconstruct a K5/K6 event with a receipt and your UTF-8 CSV")
    parser.add_argument("--commitment", default="", help="Commitment published before the draw")
    parser.add_argument("--proof", default="", help="Last published round proof")
    parser.add_argument("--beacon", type=Path, help="Use a v4 pulse or ordered v5/v6 pulse array with a public setup")
    args = parser.parse_args()
    try:
        if args.record.stat().st_size > 20000000:
            raise ValueError("File exceeds 20 MB")
        record = json.loads(args.record.read_text(encoding="utf-8"))
        if args.roster:
            record = setup_from_roster(record, args.roster)
        raw = None
        if args.beacon:
            if args.beacon.stat().st_size > 8000000:
                raise ValueError("Beacon response is too large")
            raw = json.loads(args.beacon.read_text(encoding="utf-8"))
            if not isinstance(raw, (dict, list)):
                raise ValueError("Invalid beacon response")
        result = verify(record, args.commitment, args.proof, raw)
        print(json.dumps(dict(verified=True, **result), ensure_ascii=False, indent=2))
    except (ValueError, TypeError, KeyError, OSError, csv.Error, RecursionError) as error:
        print("Verification failed: " + str(error), file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
