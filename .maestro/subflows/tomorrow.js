// Tomorrow as the app writes it, without the weekday: "4 Dec". Game setup opens
// on tomorrow (SPEC G-4). No Intl, which the flow runner's engine may not have.
var day = new Date();

day.setDate(day.getDate() + 1);

var months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

output.tomorrow = day.getDate() + ' ' + months[day.getMonth()];
