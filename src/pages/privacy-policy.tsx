import { Box, Heading, Separator, Table, Text } from "@radix-ui/themes";
import { usePageTitle, useSsrPageMeta, type SsrPage } from "../core/app";

export default function PrivacyPolicyPage() {
  usePageTitle('Privacy Policy');
  return (
    <Box>
      <div className="card">
        <Box pt="2">
          <Heading>Tangent Cash Privacy Policy</Heading>
          <Text size="1">Effective Date: 17.12.2026</Text>
          <Box my="6">
            <Text>Welcome to Tangent Cash (https://tangent.cash). We are committed to protecting your privacy and ensuring the security of any information you provide while using our website. This Privacy Policy explains how we handle the minimal amount of data necessary for the operation of our site, given that we do not store any personal information.</Text>
          </Box>
          <Heading size="4">1. Information Collection and Use</Heading>
          <Heading size="4" mt="2">1.1 Types of Data Collected</Heading>
          <Box my="4">
            <Text>We do not collect or store any personal identifiable information (PII) from users who visit our website. This means we do not gather data such as names, email addresses, physical addresses, or any other personally identifiable details.</Text>
          </Box>
          <Heading size="4">1.2 Non-Personal Information</Heading>
          <Box my="4">
            <Text>While we do not store PII, we may temporarily process non-personal information for the duration of your session on our site. This could include:</Text>
          </Box>
          <Table.Root variant="surface" style={{
            borderRadius: '24px'
          }}>
            <Table.Header>
              <Table.Row>
                <Table.ColumnHeaderCell>Source</Table.ColumnHeaderCell>
                <Table.ColumnHeaderCell>Reason</Table.ColumnHeaderCell>
              </Table.Row>
            </Table.Header>
            <Table.Body>
              <Table.Row>
                <Table.RowHeaderCell>IP Addresses</Table.RowHeaderCell>
                <Table.Cell>Temporary storage to facilitate website functionality and security.</Table.Cell>
              </Table.Row>
              <Table.Row>
                <Table.RowHeaderCell>Browser Type</Table.RowHeaderCell>
                <Table.Cell>To ensure compatibility and optimize user experience.</Table.Cell>
              </Table.Row>
              <Table.Row>
                <Table.RowHeaderCell>Operating System</Table.RowHeaderCell>
                <Table.Cell>To provide a seamless experience across different platforms.</Table.Cell>
              </Table.Row>
              <Table.Row>
                <Table.RowHeaderCell>Timestamp</Table.RowHeaderCell>
                <Table.Cell>To monitor and maintain the security of our site.</Table.Cell>
              </Table.Row>
            </Table.Body>
          </Table.Root>
          <Heading size="4" mt="6">1.3 Storage on Your Device</Heading>
          <Box my="4">
            <Text>The Tangent Cash wallet is non-custodial: your wallet keys and settings are stored locally on your device (in the application's local storage), never on our servers. Your browser also receives two small preference cookies: one remembers your public wallet address and one remembers your chosen display currency, so that pages render personalized from the very first load. They contain no secret material and are visible to you at any time; both can be deleted whenever you like, along with all other local data, by removing the wallet in the application or clearing site data in your browser.</Text>
          </Box>
          <Heading size="4" mt="2">1.4 Public Ledger</Heading>
          <Box my="4">
            <Text>The Tangent blockchain is public by design. Wallet addresses, balances and transactions that you submit are permanently visible to anyone on the network and through this explorer. Using the services does not hide activity from the public ledger.</Text>
          </Box>
          <Heading size="4" mt="6">2. Data Security</Heading>
          <Box my="4">
            <Text>We implement industry-standard security measures to protect any non-personal information temporarily processed during your session. These measures include secure server configurations and encrypted data transmission where applicable.</Text>
          </Box>
          <Heading size="4" mt="6">3. Third-Party Services</Heading>
          <Box my="4">
            <Text>We operate no analytics, advertising or tracking scripts. Some features rely on third-party infrastructure, which processes the data required to perform its function under its own privacy policy:</Text>
          </Box>
          <Box mt="2">
            <Text><b>External wallet connections: </b>connecting an external wallet (Solana, EVM-based chains, Tron) uses Reown AppKit / WalletConnect, whose relay servers help negotiate the connection between your browser and your wallet.</Text>
          </Box>
          <Box mt="2">
            <Text><b>External blockchain networks: </b>bridging and connected-wallet operations interact with third-party blockchains and their public nodes.</Text>
          </Box>
          <Box mt="2" mb="4">
            <Text><b>Community links: </b>pages may link to third-party sites such as Discord; once you follow such a link, the destination's policy applies.</Text>
          </Box>
          <Heading size="4" mt="6">4. User Rights</Heading>
          <Box my="4">
            <Text>We do not hold a profile of you, so there is no personal data of ours to access, correct or delete. Everything the application stores about you lives on your device and you can erase it at any time (remove the wallet, clear site data). To the extent applicable law grants you rights over the limited temporary processing described above, please contact us and we will honor them.</Text>
          </Box>
          <Heading size="4" mt="6">5. Changes to This Privacy Policy</Heading>
          <Box my="4">
            <Text>We may update this Privacy Policy from time to time. Any changes will be posted on this page with an updated effective date. We encourage you to review this Privacy Policy periodically to stay informed about how we are protecting your privacy.</Text>
          </Box>
          <Heading size="4" mt="6">6. Contact Information</Heading>
          <Box my="4">
            <Text>If you have any questions or concerns about this Privacy Policy, please contact us at: devs@tangent.cash</Text>
          </Box>
          <Box>
            <Separator my="6" size="4"></Separator>
          </Box>
          <Box>
            <Text>By using Tangent Cash (https://tangent.cash), you acknowledge that you have read and understood this Privacy Policy and agree to its terms. Thank you for choosing Tangent Cash!</Text>
          </Box>
        </Box>
      </div>
    </Box>
  );
}

export const ssr: SsrPage = {
  meta() {
    return useSsrPageMeta({
      title: 'Privacy Policy',
      description: 'Privacy policy of Tangent Cash: how the non-custodial wallet, DEX and blockchain explorer handle your data.',
      canonical: '/privacy-policy'
    });
  }
};
