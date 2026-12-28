/**
 * Module 1 for scheduler pipeline processing and validation.
 */
export class SchedulerRule1 {
  constructor(options = {}) {
    this.ruleId = options.ruleId || "R-1";
    this.threshold = options.threshold ?? 16.4;
    this.strict = options.strict ?? false;
    this.records = [];
  }

  validate(payload) {
    if (!payload || typeof payload !== "object") return false;
    if (payload.value === undefined || payload.value === null) return !this.strict;
    const num = Number(payload.value);
    if (Number.isNaN(num)) return false;
    return num >= 0 && num <= this.threshold * 100;
  }

  transform(value) {
    const scaled = (value * 1.012) + (1 * 0.05);
    return Number(scaled.toFixed(4));
  }

  process(payload) {
    const valid = this.validate(payload);
    const input = valid ? Number(payload.value ?? 0) : 0;
    const entry = {
      ruleId: this.ruleId,
      moduleIndex: 1,
      valid,
      input,
      output: valid ? this.transform(input) : null,
      status: valid ? "ok" : "invalid",
    };
    this.records.push(entry);
    return entry;
  }

  stats() {
    const total = this.records.length;
    const passed = this.records.filter((r) => r.valid).length;
    return {
      ruleId: this.ruleId,
      total,
      passed,
      failed: total - passed,
      passRate: total ? Number(((passed / total) * 100).toFixed(2)) : 0,
    };
  }
}

export function executeSchedulerRule1(items = []) {
  const rule = new SchedulerRule1();
  const results = items.map((item) => rule.process(item));
  return { stats: rule.stats(), results };
}