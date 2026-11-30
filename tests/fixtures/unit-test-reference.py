"""Reference solutions for every live free-response problem in both courses.

scripts/verify-unit-tests.py runs each one against its problem's cases, so a
case that contradicts its own prompt fails here rather than costing a student
marks. Written the way a student at that unit would, using only what the unit
and the ones before it teach. The ids ending in "s" are the scaffolded way a
Unit 1 or 2 student fills in result.
"""
S = {}
# ---------------- Foundations unit 1: variables, arithmetic, str()
S['u1-f1'] = "def rectangle_area(length, width):\n    return length * width\n"
S['u1-f2'] = "def whole_minutes(total_seconds):\n    return total_seconds // 60\n"
S['u1-f3'] = "def average_of_three(a, b, c):\n    return (a + b + c) / 3\n"
S['u1-f4'] = "def label_price(item, price):\n    return item + ' costs $' + str(price)\n"
S['u1-f5'] = "def is_even(number):\n    return number % 2 == 0\n"
# ---------------- unit 2: if/elif, loops
S['u2-f1'] = "def count_evens(numbers):\n    count = 0\n    for n in numbers:\n        if n % 2 == 0:\n            count = count + 1\n    return count\n"
S['u2-f2'] = "def sum_to(n):\n    total = 0\n    for i in range(1, n + 1):\n        total = total + i\n    return total\n"
S['u2-f3'] = "def count_vowels(word):\n    count = 0\n    for ch in word:\n        if ch == 'a' or ch == 'e' or ch == 'i' or ch == 'o' or ch == 'u':\n            count += 1\n    return count\n"
S['u2-f4'] = "def find_max(numbers):\n    best = numbers[0]\n    for n in numbers:\n        if n > best:\n            best = n\n    return best\n"
S['u2-f5'] = "def letter_grade(score):\n    if score >= 90:\n        return 'A'\n    elif score >= 80:\n        return 'B'\n    elif score >= 70:\n        return 'C'\n    elif score >= 60:\n        return 'D'\n    return 'F'\n"
# ---------------- unit 3: functions
S['u3-f1'] = "def apply_discount(price, percent=10):\n    return price - price * percent / 100\n"
S['u3-f2'] = "def build_greeting(name, greeting='Hello', punctuation='!'):\n    return greeting + ', ' + name + punctuation\n"
S['u3-f3'] = "def count_long_words(words, min_length=4):\n    count = 0\n    for w in words:\n        if len(w) > min_length:\n            count += 1\n    return count\n"
S['u3-f4'] = "def initials(first, last):\n    return first[0].upper() + '.' + last[0].upper() + '.'\n"
S['u3-f5'] = "def safe_average(numbers):\n    if len(numbers) == 0:\n        return 0\n    return sum(numbers) / len(numbers)\n"
# ---------------- unit 4: data structures
S['u4-f1'] = "def top_three(numbers):\n    copy = numbers[:]\n    copy.sort(reverse=True)\n    return copy[:3]\n"
S['u4-f2'] = "def count_words(words):\n    counts = {}\n    for w in words:\n        counts[w] = counts.get(w, 0) + 1\n    return counts\n"
S['u4-f3'] = "def unique_sorted(numbers):\n    values = list(set(numbers))\n    values.sort()\n    return values\n"
S['u4-f4'] = "def row_totals(grid):\n    totals = []\n    for row in grid:\n        totals.append(sum(row))\n    return totals\n"
S['u4-f5'] = "def passing_students(scores):\n    names = []\n    for name, score in scores.items():\n        if score >= 60:\n            names.append(name)\n    return names\n"
# ---------------- unit 5 (as currently written: no imports)
S['u5-f1'] = "def factorial(n):\n    result = 1\n    for i in range(2, n + 1):\n        result *= i\n    return result\n"
S['u5-f2'] = "def gcd(a, b):\n    while b:\n        a, b = b, a % b\n    return a\n"
S['u5-f3'] = "def median(numbers):\n    if not numbers:\n        return 0\n    s = numbers[:]\n    s.sort()\n    mid = len(s) // 2\n    if len(s) % 2:\n        return s[mid]\n    return (s[mid - 1] + s[mid]) / 2\n"
S['u5-f4'] = "def sum_of_digits(n):\n    total = 0\n    while n > 0:\n        total += n % 10\n        n //= 10\n    return total\n"
S['u5-f5'] = "def is_prime(n):\n    if n < 2:\n        return False\n    for d in range(2, n):\n        if n % d == 0:\n            return False\n    return True\n"
# ---------------- unit 6: OOP
S['u6-f1'] = "class Rectangle:\n    def __init__(self, width, height):\n        self.width = width\n        self.height = height\n    def area(self):\n        return self.width * self.height\n    def perimeter(self):\n        return 2 * self.width + 2 * self.height\n\ndef rectangle_stats(width, height):\n    r = Rectangle(width, height)\n    return [r.area(), r.perimeter()]\n"
S['u6-f2'] = "class BankAccount:\n    def __init__(self, balance):\n        self.balance = balance\n    def deposit(self, amount):\n        self.balance += amount\n    def withdraw(self, amount):\n        if amount <= self.balance:\n            self.balance -= amount\n\ndef final_balance(start, deposits, withdrawals):\n    acct = BankAccount(start)\n    for d in deposits:\n        acct.deposit(d)\n    for w in withdrawals:\n        acct.withdraw(w)\n    return acct.balance\n"
S['u6-f3'] = "class Animal:\n    def speak(self):\n        return '...'\nclass Dog(Animal):\n    def speak(self):\n        return 'Woof'\nclass Cat(Animal):\n    def speak(self):\n        return 'Meow'\n\ndef all_sounds(kinds):\n    out = []\n    for k in kinds:\n        if k == 'dog':\n            a = Dog()\n        elif k == 'cat':\n            a = Cat()\n        else:\n            a = Animal()\n        out.append(a.speak())\n    return out\n"
S['u6-f4'] = "class Item:\n    def __init__(self, name, quantity, unit_price):\n        self.name = name\n        self.quantity = quantity\n        self.unit_price = unit_price\n    def total_value(self):\n        return self.quantity * self.unit_price\n\ndef inventory_total(items):\n    total = 0\n    for name, q, p in items:\n        total += Item(name, q, p).total_value()\n    return total\n"
S['u6-f5'] = "class Employee:\n    def __init__(self, name, base_pay):\n        self.name = name\n        self.base_pay = base_pay\n    def pay(self):\n        return self.base_pay\nclass Manager(Employee):\n    def __init__(self, name, base_pay):\n        super().__init__(name, base_pay)\n    def pay(self):\n        return self.base_pay + 1000\n\ndef payroll(rows):\n    out = []\n    for role, base in rows:\n        e = Manager(role, base) if role == 'manager' else Employee(role, base)\n        out.append(e.pay())\n    return out\n"
# ---------------- unit 7: files and errors
S['u7-f1'] = "def count_content_lines(lines):\n    count = 0\n    for line in lines:\n        if line.strip():\n            count += 1\n    return count\n"
S['u7-f2'] = "def parse_config(lines):\n    settings = {}\n    for line in lines:\n        line = line.strip()\n        if not line or line.startswith('#') or '=' not in line:\n            continue\n        key, value = line.split('=', 1)\n        key = key.strip()\n        value = value.strip()\n        if not key:\n            continue\n        settings[key] = value\n    return settings\n"
S['u7-f3'] = "def safe_divide(a, b):\n    try:\n        return a / b\n    except ZeroDivisionError:\n        return 'undefined'\n"
S['u7-f4'] = "def to_ints(values, default):\n    out = []\n    for v in values:\n        try:\n            out.append(int(v))\n        except ValueError:\n            out.append(default)\n    return out\n"
S['u7-f5'] = "def withdraw_result(balance, amount):\n    try:\n        if amount <= 0:\n            raise ValueError('Invalid amount')\n        if amount > balance:\n            raise ValueError('Insufficient funds')\n        return balance - amount\n    except ValueError as e:\n        return str(e)\n"
# ---------------- unit 8: testing and debugging
S['u8-f1'] = "def run_checks(pairs):\n    count = 0\n    for actual, expected in pairs:\n        if actual == expected:\n            count += 1\n    return count\n"
S['u8-f2'] = "def assert_equal_message(actual, expected):\n    if actual == expected:\n        return 'PASS'\n    return 'FAIL: expected ' + str(expected) + ', got ' + str(actual)\n"
S['u8-f3'] = "def find_index(items, target):\n    for i in range(len(items)):\n        if items[i] == target:\n            return i\n    return -1\n"
S['u8-f4'] = "def validate_age(value):\n    try:\n        n = int(value)\n    except ValueError:\n        return 'not a number'\n    if n < 0 or n > 120:\n        return 'out of range'\n    return 'valid'\n"
S['u8-f5'] = "def is_sorted(numbers):\n    for i in range(1, len(numbers)):\n        if numbers[i] < numbers[i - 1]:\n            return False\n    return True\n"
# ---------------- unit 9: advanced
S['u9-f1'] = "def fib(n):\n    if n == 0:\n        return 0\n    if n == 1:\n        return 1\n    return fib(n - 1) + fib(n - 2)\n"
S['u9-f2'] = "def flatten(nested):\n    out = []\n    for item in nested:\n        if isinstance(item, list):\n            out.extend(flatten(item))\n        else:\n            out.append(item)\n    return out\n"
S['u9-f3'] = "import json\n\ndef top_scorer(json_text):\n    people = json.loads(json_text)\n    best = ''\n    best_score = None\n    for p in people:\n        if best_score is None or p['score'] > best_score:\n            best = p['name']\n            best_score = p['score']\n    return best\n"
S['u9-f4'] = "from datetime import date\n\ndef days_between(start, end):\n    return (date.fromisoformat(end) - date.fromisoformat(start)).days\n"
S['u9-f5'] = "def csv_totals(text):\n    totals = {}\n    for line in text.split('\\n')[1:]:\n        if not line.strip():\n            continue\n        name, amount = line.split(',')\n        totals[name] = totals.get(name, 0) + int(amount)\n    return totals\n"
# ---------------- unit 10: capstone
S['u10-f1'] = "def format_table(rows):\n    lines = []\n    for name, qty in rows:\n        lines.append(f'{name:<10}{qty:>5}')\n    return '\\n'.join(lines)\n"
S['u10-f2'] = "def menu_choice(choice, options):\n    try:\n        n = int(choice)\n    except ValueError:\n        return 'Invalid choice'\n    if 1 <= n <= len(options):\n        return options[n - 1]\n    return 'Invalid choice'\n"
S['u10-f3'] = "def quiz_score(answers, key):\n    total = len(key)\n    correct = 0\n    for a, k in zip(answers, key):\n        if a == k:\n            correct += 1\n    percent = int(100 * correct / total) if total else 0\n    return {'correct': correct, 'total': total, 'percent': percent}\n"
S['u10-f4'] = "def progress_bar(done, total, width):\n    if total == 0:\n        filled = 0\n        pct = 0\n    else:\n        filled = int(width * done / total)\n        pct = int(100 * done / total)\n    return '[' + '#' * filled + '-' * (width - filled) + '] ' + str(pct) + '%'\n"
S['u10-f5'] = "def validate_project_name(name):\n    problems = []\n    s = name.strip()\n    if not s:\n        problems.append('Name must not be empty')\n    if len(s) > 20:\n        problems.append('Name is too long')\n    if ' ' in s:\n        problems.append('Name must not contain spaces')\n    return problems\n"
# ---------------- Python for Data
S['u1d-f1'] = "def average_by_city(rows):\n    totals = {}\n    counts = {}\n    for r in rows:\n        totals[r['city']] = totals.get(r['city'], 0) + r['score']\n        counts[r['city']] = counts.get(r['city'], 0) + 1\n    return {c: totals[c] / counts[c] for c in totals}\n"
S['u2d-f1'] = "def clean_scores(values):\n    out = []\n    for v in values:\n        try:\n            out.append(float(v))\n        except ValueError:\n            pass\n    return out\n"
S['u3d-f1'] = "import numpy as np\n\ndef tall_column_means(rows, threshold):\n    means = np.array(rows).mean(axis=0)\n    return [float(m) for m in means if m > threshold]\n"
S['u4d-f1'] = "import pandas as pd\n\ndef column_types(records):\n    df = pd.DataFrame(records)\n    return {c: str(t) for c, t in df.dtypes.items()}\n"
S['u5d-f1'] = "import pandas as pd\n\ndef missing_counts(records):\n    df = pd.DataFrame(records)\n    return {c: int(n) for c, n in df.isna().sum().items()}\n"
S['u6d-f1'] = "import pandas as pd\n\ndef pass_rate(records, mark):\n    if not records:\n        return 0.0\n    df = pd.DataFrame(records)\n    return float((df['score'] >= mark).mean())\n"
S['u7d-f1'] = "import pandas as pd\n\ndef group_report(records):\n    df = pd.DataFrame(records)\n    g = df.groupby('city')['score'].agg(['count', 'mean'])\n    return {c: [int(r['count']), float(r['mean'])] for c, r in g.iterrows()}\n"
S['u8d-f1'] = "import pandas as pd\n\ndef join_counts(left, right):\n    l = pd.DataFrame(left)\n    r = pd.DataFrame(right)\n    return [len(l.merge(r, on='id', how='inner')), len(l.merge(r, on='id', how='left'))]\n"
S['u9d-f1'] = "import pandas as pd\n\ndef monthly_totals(pairs):\n    if not pairs:\n        return {}\n    df = pd.DataFrame(pairs, columns=['date', 'amount'])\n    df['date'] = pd.to_datetime(df['date'])\n    totals = df.groupby(df['date'].dt.strftime('%Y-%m'))['amount'].sum()\n    return {k: int(v) for k, v in totals.items()}\n"
S['u10d-f1'] = "import pandas as pd\n\ndef finding(records):\n    df = pd.DataFrame(records)\n    g = df.groupby('city')['score'].agg(['mean', 'count'])\n    city = g['mean'].idxmax()\n    return f\"{city} leads on {round(g.loc[city, 'mean'], 1)} across {int(g.loc[city, 'count'])} rows\"\n"
S['u1-f6'] = "def to_fahrenheit(celsius):\n    result = celsius * 9 / 5 + 32\n\n    return result\n"
S['u5-f6'] = "import math\n\ndef hypotenuse(a, b):\n    return math.sqrt(a * a + b * b)\n"
# Unit 1 and 2 written the scaffolded way, setting result only
S['u1-f1s'] = "def rectangle_area(length, width):\n    result = length * width\n\n    return result\n"
S['u2-f1s'] = "def count_evens(numbers):\n    result = 0\n    for n in numbers:\n        if n % 2 == 0:\n            result = result + 1\n\n    return result\n"
S['u2-f5s'] = "def letter_grade(score):\n    result = ''\n    if score >= 90:\n        result = 'A'\n    elif score >= 80:\n        result = 'B'\n    elif score >= 70:\n        result = 'C'\n    elif score >= 60:\n        result = 'D'\n    else:\n        result = 'F'\n\n    return result\n"
S['u1d-f2'] = 'def count_by_city(rows):\n    counts = {}\n    for r in rows:\n        counts[r["city"]] = counts.get(r["city"], 0) + 1\n    return counts\n'
S['u1d-f3'] = 'def best_name(rows):\n    if not rows:\n        return ""\n    best = rows[0]\n    for r in rows:\n        if r[1] > best[1]:\n            best = r\n    return best[0]\n'
S['u2d-f2'] = 'def unique_names(names):\n    seen = set()\n    out = []\n    for n in names:\n        key = n.strip().lower()\n        if key not in seen:\n            seen.add(key)\n            out.append(n.strip())\n    return out\n'
S['u2d-f3'] = 'def ranked_names(rows):\n    ordered = sorted(rows, key=lambda r: float(r[1]), reverse=True)\n    return [r[0] for r in ordered]\n'
S['u3d-f2'] = 'import numpy as np\n\ndef scaled(values, factor):\n    return (np.array(values) * factor).tolist()\n'
S['u3d-f3'] = 'import numpy as np\n\ndef count_between(values, low, high):\n    a = np.array(values)\n    return int(((a >= low) & (a <= high)).sum())\n'
S['u4d-f2'] = 'import pandas as pd\n\ndef column_max(records, column):\n    df = pd.DataFrame(records)\n    return df[column].max()\n'
S['u4d-f3'] = 'import pandas as pd\n\ndef with_total(records):\n    df = pd.DataFrame(records)\n    df["total"] = df["a"] + df["b"]\n    return df["total"].tolist()\n'
S['u5d-f2'] = 'import io\nimport pandas as pd\n\ndef semicolon_shape(text):\n    df = pd.read_csv(io.StringIO(text), sep=";")\n    return [df.shape[0], df.shape[1]]\n'
S['u5d-f3'] = 'import io\nimport pandas as pd\n\ndef missing_after_load(text, markers):\n    df = pd.read_csv(io.StringIO(text), na_values=markers)\n    return int(df.isna().sum().sum())\n'
S['u6d-f2'] = 'import pandas as pd\n\ndef top_names(records, n):\n    df = pd.DataFrame(records)\n    return df.nlargest(n, "score")["name"].tolist()\n'
S['u6d-f3'] = 'import pandas as pd\n\ndef band_counts(scores):\n    bands = pd.cut(scores, bins=[0, 50, 75, 100], labels=["low", "mid", "high"], include_lowest=True)\n    counts = {"low": 0, "mid": 0, "high": 0}\n    for b in bands:\n        counts[b] += 1\n    return counts\n'
S['u7d-f2'] = 'import pandas as pd\n\ndef city_max(records):\n    df = pd.DataFrame(records)\n    return {city: value for city, value in df.groupby("city")["score"].max().items()}\n'
S['u7d-f3'] = 'import pandas as pd\n\ndef above_city_mean(records):\n    df = pd.DataFrame(records)\n    means = df.groupby("city")["score"].transform("mean")\n    return int((df["score"] > means).sum())\n'
S['u8d-f2'] = 'import pandas as pd\n\ndef unmatched_ids(left, right):\n    l = pd.DataFrame(left)\n    r = pd.DataFrame(right)\n    joined = l.merge(r, on="id", how="left", indicator=True)\n    return joined[joined["_merge"] == "left_only"]["id"].tolist()\n'
S['u8d-f3'] = 'import pandas as pd\n\ndef melted_rows(records):\n    df = pd.DataFrame(records)\n    return len(df.melt(id_vars="name"))\n'
S['u9d-f2'] = 'import pandas as pd\n\ndef months_of(dates):\n    return pd.to_datetime(pd.Series(dates, dtype="object")).dt.month.tolist()\n'
S['u9d-f3'] = 'import pandas as pd\n\ndef biggest_rise(values):\n    if len(values) < 2:\n        return 0\n    rise = pd.Series(values).diff().max()\n    return float(rise) if rise > 0 else 0\n'
S['u10d-f2'] = 'def mean_label(values):\n    if not values:\n        return "no data"\n    mean = sum(values) / len(values)\n    return f"{mean:.1f} (n={len(values)})"\n'
S['u10d-f3'] = 'import pandas as pd\n\ndef summary_lines(records):\n    df = pd.DataFrame(records)\n    t = df.groupby("city")["score"].agg(["mean", "count"]).sort_values("mean", ascending=False)\n    return [f"{city}: {row[\'mean\']:.1f} (n={int(row[\'count\'])})" for city, row in t.iterrows()]\n'
