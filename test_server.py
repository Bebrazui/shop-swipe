from pathlib import Path
import tempfile

import server


def main() -> None:
    assert server.normalize_query("  КаПуСтА   белокочанная ") == "капуста белокочанная"

    sample = {
        "items": [
            {
                "id": "123",
                "name": "Майонез Провансаль 67%",
                "price": 12999,
                "promotion": {"oldPrice": 15999, "discountPercent": 19},
                "gallery": [{"type": "IMAGE", "url": "https://example.com/a.webp"}],
                "weighted": False,
            }
        ]
    }
    parsed = server.extract_items(sample)
    assert len(parsed) == 1
    assert parsed[0]["priceRub"] == 129.99
    assert parsed[0]["oldPriceRub"] == 159.99
    assert parsed[0]["discountPercent"] == 19
    assert parsed[0]["imageUrl"] == "https://example.com/a.webp"

    with tempfile.TemporaryDirectory() as tmp:
        db = Path(tmp) / "test.db"
        server.init_db(db)
        assert server.read_cache("майонез", "992301", db) is None
        server.write_cache("майонез", "992301", parsed, db)
        assert server.read_cache("майонез", "992301", db) == parsed

    print("self-check passed")


if __name__ == "__main__":
    main()
