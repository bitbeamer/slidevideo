# SlideVideo website infrastructure

The website playbook manages a CloudFormation stack in `us-east-1`, which is required for the CloudFront certificate. It provisions a versioned private S3 origin, a CloudFront distribution with security headers, `/404.html` error handling, `www.slidevideo.dev` `301` canonical redirects, `slidevideo.io` / `www.slidevideo.io` `302` temporary redirects, and `Accept: text/markdown` content negotiation, an ACM certificate for `slidevideo.dev`, `www.slidevideo.dev`, `slidevideo.io`, and `www.slidevideo.io`, and an upload role for the repository's `website-release` environment. The website playbook takes Route 53 public hosted zone IDs for both `slidevideo.dev` and `slidevideo.io`.

## Install prerequisites

Use Ansible with boto3 and botocore in its Python environment. Select AWS credentials for the account that owns the public zone. From the repository root, install the collection and check the playbook syntax.

```sh
ansible-galaxy collection install -r ansible/iaac/requirements.yml
ansible-playbook -i localhost, --syntax-check ansible/iaac/website.yml
ansible-playbook -i localhost, --syntax-check ansible/iaac/website-media.yml
```

All three commands must exit zero. The syntax checks do not access AWS.

## Prepare DNS in a new AWS account

Create the SlideVideo member account in AWS Organizations and configure an AWS CLI profile named `slidevideo` for it. Set `slidevideo_account_id` to the new member account ID. Set `slidevideo_source_profile` and `slidevideo_old_zone_id` to the profile and hosted zone ID for the current `slidevideo.io` zone. Export the existing records to a local file.

```sh
mkdir -p "$HOME/.config/slidevideo"
slidevideo_dns_records="$HOME/.config/slidevideo/dns-records.json"
aws --profile "$slidevideo_source_profile" route53 list-resource-record-sets \
  --hosted-zone-id "$slidevideo_old_zone_id" --output json > "$slidevideo_dns_records"
```

Confirm the export exits zero and contains `ResourceRecordSets` before applying the DNS playbook.

```sh
export AWS_PROFILE=slidevideo
ansible-playbook -i localhost, ansible/iaac/dns.yml \
  -e "slidevideo_aws_account_id=$slidevideo_account_id" \
  -e "@$slidevideo_dns_records"
```

The play must end with zero failed tasks and print `HostedZoneId` and `NameServers`. It copies simple records, including the existing mail records. Route 53 generates the apex NS and SOA records, and the website stack owns the apex A and AAAA aliases. If the playbook rejects a record, migrate it before switching nameservers. Keep the export as input for future DNS changes.

Compare the new records with the old zone. At the domain registrar, replace the current nameservers with the printed `NameServers`. Confirm DNS resolution and preserve the old zone for at least 48 hours after the switch. Inbound SES keeps using the existing MX record and receipt rules. Use the new `HostedZoneId` for both stacks. [Route 53 migration guide](https://docs.aws.amazon.com/Route53/latest/DeveloperGuide/hosted-zones-migrating.html)

## Apply the website stack

Set `slidevideo_dev_hosted_zone_id` (`slidevideo.dev`) and `slidevideo_hosted_zone_id` (`slidevideo.io`) to the public Route 53 hosted zone IDs in the deployment account and apply the website stack.

```sh
ansible-playbook -i localhost, ansible/iaac/website.yml \
  -e "slidevideo_dev_hosted_zone_id=$slidevideo_dev_zone_id" \
  -e "slidevideo_hosted_zone_id=$slidevideo_io_zone_id"
```

If the account already has an IAM provider for `token.actions.githubusercontent.com`, supply its ARN as `slidevideo_github_oidc_provider_arn`. The playbook must complete with zero failed tasks and show `SiteBucketName`, `SiteLogsBucketName`, `SiteDistributionId` and `DeployRoleArn`. CloudFront writes standard access logs (without cookies) under `s3://<SiteLogsBucketName>/cloudfront/` with automatic 14-day S3 lifecycle expiration; summarize npm downloads and CloudFront CLI/agent/web adoption metrics with [`node scripts/adoption/report.mjs`](../../scripts/adoption/README.md). Use the stack outputs to [configure Deploy website](../../website/README.md#deploy-the-artifact).

## Activate the domain

The first apply can add ACM validation records to the zone. After preparing the release artifact and approving the traffic change, reapply with `-e slidevideo_activate_dns=true` to add the apex A and AAAA aliases. If those names already have records, reconcile them with the zone owner before activating the aliases.

The **Deploy website** workflow uploads the site and invalidates CloudFront. Use a previous saved static artifact to roll back a content release.

## Upload website media

Homepage and `/examples.html` recordings, posters, and captions live outside Git under `s3://$SITE_BUCKET/media/`. Place the local files (`.mp4`, `.jpg`, `.jpeg`, `.png`, `.webp`, or `.vtt`) in `website/media/`, select AWS credentials for the website account, and run the media playbook.

```sh
export AWS_PROFILE=slidevideo
ansible-playbook -i localhost, ansible/iaac/website-media.yml
```

To read from another folder, pass `-e "slidevideo_media_dir=/path/to/media"`. The playbook reads `SiteBucketName` and `SiteDistributionId` from the `slidevideo-website` stack in `us-east-1`, uploads new or changed files with explicit `Content-Type` headers (including `text/vtt` on `.vtt` files), and invalidates `/media/*` in CloudFront. The play must exit zero with zero failed tasks.

## Password-protect the website

To require a shared login on `slidevideo.dev`, put the credentials in a plain Ansible vars file at `~/.config/slidevideo/website-auth.yml`. Keep the file outside Git with mode `600`. Use printable ASCII without spaces and choose a strong password. The username cannot contain a colon.

```yaml
slidevideo_website_basic_auth:
  username: preview
  password: "replace-with-your-password"
```

Add `-e "@$HOME/.config/slidevideo/website-auth.yml"` to the website playbook command. Keep passing the existing stack options, including `-e slidevideo_activate_dns=true` if the domain is already active. Ansible sends a credential hash to CloudFormation. CloudFront checks every request, including cached pages and assets. [CloudFront viewer-request functions](https://docs.aws.amazon.com/AmazonCloudFront/latest/DeveloperGuide/function-code-choose-purpose.html#function-code-choose-purpose-viewer-request-response)

After CloudFront finishes updating, run `curl -I https://slidevideo.dev/ https://slidevideo.dev/assets/favicon.svg`. Both responses should be HTTP 401. Open the site in a browser and confirm it loads after signing in. To make the site public, reapply the playbook with the same stack options and omit the auth vars file.
