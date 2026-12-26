import qrcode from 'qrcode-generator';

// The same address as the text link. No request leaves this page.
export function linkCode(address: string) {
	const code = qrcode(0, 'M');
	code.addData(address);
	code.make();
	return code.createDataURL(5, 20);
}
