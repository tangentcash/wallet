import { Box, Heading, Separator, Table, Text } from "@radix-ui/themes";
import { useEffect } from "react";
import { AppData, useSsrPageMeta, type SsrPage } from "../core/app";

export default function PrivacyPolicyPage() {
  useEffect(() => {
    AppData.setTitle('Privacy policy');
  }, []);
  return (
    <Box>
      <div className="card">
        <Box pt="2">
          <Heading>Tangent Privacy Policy</Heading>
          <Text size="1">Effective Date: 15.08.2025</Text>
          <Box my="6">
            <Text>Welcome to Tangent (https://tangent.cash). We are committed to protecting your privacy and ensuring the security of any information you provide while using our website. This Privacy Policy explains how we handle the minimal amount of data necessary for the operation of our site, given that we do not store any personal information.</Text>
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
          <Heading size="4" mt="6">2. Data Security</Heading>
          <Box my="4">
            <Text>We implement industry-standard security measures to protect any non-personal information temporarily processed during your session. These measures include secure server configurations and encrypted data transmission where applicable.</Text>
          </Box>
          <Heading size="4" mt="6">3. Third-Party Services</Heading>
          <Box my="4">
            <Text>We do not use third-party services that track or collect user data without explicit consent. Any third-party integrations are chosen for their commitment to privacy and lack of data storage capabilities.</Text>
          </Box>
          <Heading size="4" mt="6">4. User Rights</Heading>
          <Box my="4">
            <Text>Since we do not store any personal information, users do not have rights related to data access, correction, or deletion. However, if you have any concerns or questions, please feel free to contact us.</Text>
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
            <Text>By using Tangent (https://tangent.cash), you acknowledge that you have read and understood this Privacy Policy and agree to its terms. Thank you for choosing our website!</Text>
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
      description: 'Privacy policy of Tangent: how the non-custodial wallet, DEX and blockchain explorer handle your data.',
      canonical: '/privacy-policy'
    });
  }
};
