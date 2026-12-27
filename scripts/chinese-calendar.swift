// Run with Apple Foundation to regenerate the Chinese lunar months used by My Hikes.
// swift scripts/chinese-calendar.swift | npx prettier --parser json > src/lib/library/activity/chinese-months.json
// Each row gives the Gregorian date of lunar New Year, the repeated month (0 for a common year),
// and its month lengths in order: S is 29 days, L is 30. Buffer years cover adjacent comparisons.
// The consecutive civil intervals supply the lengths. Near a midnight new moon, Foundation can
// report day zero before the next month’s civil interval starts.
import Foundation

let utc = TimeZone(secondsFromGMT: 0)!
var gregorian = Calendar(identifier: .gregorian)
gregorian.timeZone = utc
var chinese = Calendar(identifier: .chinese)
chinese.timeZone = utc
let isoDay = ISO8601DateFormatter()
isoDay.timeZone = utc
isoDay.formatOptions = [.withFullDate]

let rows = (1898...2101).map { year in
    let july = gregorian.date(from: DateComponents(year: year, month: 7, day: 1))!
    let span = chinese.dateInterval(of: .year, for: july)!
    var date = span.start
    var leap = 0
    var lengths = ""
    while date < span.end {
        let month = chinese.dateInterval(of: .month, for: date)!
        let parts = chinese.dateComponents([.month, .isLeapMonth], from: date)
        let days = gregorian.dateComponents([.day], from: month.start, to: month.end).day!
        precondition(month.start == date && month.end <= span.end && (days == 29 || days == 30))
        if parts.isLeapMonth == true { leap = parts.month! }
        lengths.append(days == 29 ? "S" : "L")
        date = month.end
    }
    precondition(lengths.count == (leap == 0 ? 12 : 13))
    return "[\"\(isoDay.string(from: span.start))\", \(leap), \"\(lengths)\"]"
}
print("[\n" + rows.joined(separator: ",\n") + "\n]")
