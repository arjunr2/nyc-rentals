import unittest

from scan import dollars, habitat_detail, refresh, terms


class Scanner(unittest.TestCase):
    def test_rate(self):
        self.assertEqual(dollars("$ 3,200"), 3200)
        self.assertEqual(terms("1 year minimum"), [12, None])
        self.assertEqual(terms("3-6 months"), [3, 6])
        self.assertEqual(terms("2 month min - 6 months max"), [2, 6])
        self.assertEqual(terms("$140/month cleaning fee"), [1, None])

    def test_empty_feed_keeps_snapshot(self):
        old = {"items": [{"id": "a"}], "time": "2026-12-20"}
        data = refresh("test", lambda read: [], old)
        self.assertEqual(data, {**old, "failed": True})

    def test_seasonal_prices(self):
        html = """
        <script>var url='staticmap?center=40.78,-73.97'</script>
        <div class="ap-descr-subtitle">1 Bedroom, 1 Bathroom</div>
        <div class="ap-info-address">West 80th Street</div>
        <img class="apt-photo" src="/photo.jpg">
        <table class="ap-avail-table">
        <tr><td>Jun 01 2099</td><td>open</td><td>2</td>
        <td class="price-cur-1">$4,500</td><td>3 months max</td></tr>
        <tr><td></td><td></td><td>2</td>
        <td class="price-cur-1">$3,500</td><td>6 months min</td></tr></table>"""
        r = habitat_detail(html, "123", "Manhattan", "Upper West Side")
        self.assertEqual(r["rates"][1]["start"], "2099-06-01")
        self.assertEqual(r["rates"][1]["min"], 6)
        self.assertEqual(r["rates"][0]["max"], 3)
