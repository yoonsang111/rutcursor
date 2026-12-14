import React, { useState, useEffect } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { useLocations } from '../context/LocationContext';
import { Country, Region } from '@tourstream/shared';
import { Button, ButtonLink, Card, Field, PageHeader, inputClass, selectClass } from '../components/ui';
import { useConfirm, useToast } from '../components/feedback';

const MAX_IMAGE_SIZE_BYTES = 3 * 1024 * 1024; // 3MB
const MIN_IMAGE_WIDTH = 1200;
const MIN_IMAGE_HEIGHT = 675;
const RECOMMENDED_RATIO = 16 / 9;
const RATIO_TOLERANCE = 0.12;

const readImageMeta = (file: File): Promise<{ dataUrl: string; width: number; height: number }> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => {
      const dataUrl = String(reader.result || '');
      if (!dataUrl) {
        reject(new Error('이미지를 읽을 수 없습니다.'));
        return;
      }
      const img = new Image();
      img.onload = () => {
        resolve({
          dataUrl,
          width: Number(img.width || 0),
          height: Number(img.height || 0),
        });
      };
      img.onerror = () => reject(new Error('유효한 이미지 파일이 아닙니다.'));
      img.src = dataUrl;
    };
    reader.onerror = () => reject(new Error('이미지 파일 읽기에 실패했습니다.'));
    reader.readAsDataURL(file);
  });

export default function LocationFormPage() {
  const { id } = useParams<{ id?: string }>();
  const [searchParams] = useSearchParams();
  const type = searchParams.get('type') as 'country' | 'region' | null;
  const navigate = useNavigate();
  const {
    countries,
    regions,
    addCountry,
    addRegion,
    updateCountry,
    updateRegion,
    countryNameWarning,
  } = useLocations();

  const isEdit = !!id;
  const locationType = type || (isEdit ? (regions.find(r => r.id === id) ? 'region' : 'country') : 'country');
  const isRegion = locationType === 'region';

  const location = isEdit && isRegion
    ? regions.find(r => r.id === id)
    : isEdit
    ? countries.find(c => c.id === id)
    : null;

  const [formData, setFormData] = useState({
    name: '',
    countryId: '',
    image: '',
    englishName: '',
  });
  const [imageGuideMessage, setImageGuideMessage] = useState('');
  const [imageError, setImageError] = useState('');
  const [errors, setErrors] = useState<{ name?: string; countryId?: string; englishName?: string }>({});
  const toast = useToast();
  const confirm = useConfirm();

  useEffect(() => {
    if (location) {
      if (isRegion) {
        const region = location as Region;
        setFormData({
          name: region.name,
          countryId: region.countryId,
          image: region.image || '',
          englishName: region.englishName || '',
        });
      } else {
        const country = location as Country;
        setFormData({
          name: country.name,
          countryId: '',
          image: country.image || '',
          englishName: country.englishName || '',
        });
      }
    }
  }, [location, isRegion]);

  // 입력한 영어 이름이 실제로 어떤 주소가 되는지 그대로 보여 준다 (LocationContext 와 같은 규칙)
  const slugPreview = formData.englishName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();

    const nextErrors: typeof errors = {};
    if (isRegion && !formData.countryId) nextErrors.countryId = '국가를 골라 주세요.';
    if (!formData.name.trim()) nextErrors.name = '이름을 입력해 주세요.';
    if (!slugPreview) nextErrors.englishName = '영어 이름을 입력해 주세요. 주소가 돼요.';
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) return;

    if (!isEdit && !isRegion) {
      const warning = countryNameWarning(formData.name);
      if (warning && !(await confirm({ title: '국가로 등록할까요?', message: warning, confirmLabel: '국가로 등록' }))) return;
    }
    const problem = isEdit && id
      ? (isRegion ? updateRegion(id, formData.name, formData.image, formData.englishName) : updateCountry(id, formData.name, formData.image, formData.englishName))
      : (isRegion ? addRegion(formData.name, formData.countryId, formData.image, formData.englishName) : addCountry(formData.name, formData.image, formData.englishName));
    if (problem) {
      setErrors({ name: problem });
      return;
    }

    toast.success(`${isRegion ? '지역' : '국가'} '${formData.name.trim()}'을(를) ${isEdit ? '저장' : '등록'}했어요`);
    navigate('/locations');
  };

  const handleImageFile = async (file: File | undefined) => {
    setImageError('');
    if (!file) return;
    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      setImageError('이미지 용량은 3MB 이하만 올릴 수 있어요.');
      return;
    }
    try {
      const { dataUrl, width, height } = await readImageMeta(file);
      if (width < MIN_IMAGE_WIDTH || height < MIN_IMAGE_HEIGHT) {
        setImageError(`이미지 해상도는 최소 ${MIN_IMAGE_WIDTH}x${MIN_IMAGE_HEIGHT} 이상이어야 해요. (지금 ${width}x${height})`);
        return;
      }
      const ratio = width / height;
      setImageGuideMessage(Math.abs(ratio - RECOMMENDED_RATIO) > RATIO_TOLERANCE ? `권장 비율(16:9)과 달라요. 지금 비율: ${ratio.toFixed(2)}:1` : '권장 비율(16:9)에 맞는 이미지예요.');
      setFormData((prev) => ({ ...prev, image: dataUrl }));
    } catch (error: any) {
      setImageError(error?.message || '이미지를 확인하는 중 오류가 났어요.');
    }
  };

  const kind = isRegion ? '지역' : '국가';
  return (
    <div className="max-w-2xl">
      <PageHeader
        back={<Link to="/locations" className="text-sm text-gray-500 hover:text-gray-800">← 지역</Link>}
        title={`${kind} ${isEdit ? '수정' : '등록'}`}
      />
      <form onSubmit={handleSubmit} noValidate>
        <Card>
          <div className="space-y-5">
            {isRegion &&
              (countries.length > 0 ? (
                <Field label="국가" htmlFor="location-country" required error={errors.countryId} hint={isEdit ? '등록한 뒤에는 국가를 바꿀 수 없어요.' : undefined}>
                  <select
                    id="location-country"
                    value={formData.countryId}
                    onChange={(e) => { setFormData({ ...formData, countryId: e.target.value }); setErrors({ ...errors, countryId: undefined }); }}
                    className={selectClass('w-full')}
                    disabled={isEdit}
                  >
                    <option value="">국가를 고르세요</option>
                    {countries.map((country) => (
                      <option key={country.id} value={country.id}>
                        {country.name}
                      </option>
                    ))}
                  </select>
                </Field>
              ) : (
                <div className="rounded-lg border border-yellow-200 bg-yellow-50 p-4">
                  <p className="text-sm text-yellow-800">국가가 아직 없어요. 먼저 국가를 등록해 주세요.</p>
                  <ButtonLink to="/locations/new?type=country" size="sm" className="mt-3">
                    국가 등록하기
                  </ButtonLink>
                </div>
              ))}

            <Field label={`${kind} 이름`} htmlFor="location-name" required error={errors.name}>
              <input
                id="location-name"
                type="text"
                value={formData.name}
                onChange={(e) => { setFormData({ ...formData, name: e.target.value }); setErrors({ ...errors, name: undefined }); }}
                className={inputClass(!!errors.name)}
                placeholder={isRegion ? '예: 오사카' : '예: 일본'}
              />
            </Field>

            {/*
              영어 이름이 그대로 주소가 된다. 전에는 이 칸이 없어서 코드가 한글을 소리나는 대로 옮겼고
              /region/sseuchwan(쓰촨) 같은 주소가 나왔다. 그래서 필수로 받는다.
            */}
            <Field
              label="영어 이름 (주소에 사용)"
              htmlFor="location-english"
              required
              error={errors.englishName}
              hint={
                <>
                  주소가 이렇게 만들어져요 — <code className="font-mono text-gray-700">tourstream.kr/{isRegion ? 'region' : 'country'}/{slugPreview || '...'}</code>
                  <br />
                  영어 소문자로 적어 주세요. 띄어쓰기는 자동으로 <code className="font-mono">-</code> 로 바뀌어요.
                </>
              }
            >
              <input
                id="location-english"
                type="text"
                value={formData.englishName}
                onChange={(e) => { setFormData({ ...formData, englishName: e.target.value }); setErrors({ ...errors, englishName: undefined }); }}
                className={inputClass(!!errors.englishName)}
                placeholder={isRegion ? '예: osaka, san-francisco' : '예: japan, united-states'}
              />
            </Field>

            <Field label={`${kind} 대표 이미지`} htmlFor="location-image-url" error={imageError} hint={`3MB 이하 · 최소 ${MIN_IMAGE_WIDTH}x${MIN_IMAGE_HEIGHT} · 권장 비율 16:9`}>
              <div className="space-y-3">
                {formData.image && (
                  <div className="relative w-full max-w-sm">
                    <img
                      src={formData.image}
                      alt={`${kind} 대표 이미지 미리보기`}
                      className="aspect-video w-full rounded-lg border border-gray-200 object-cover"
                      onError={(e) => { e.currentTarget.style.visibility = 'hidden'; }}
                    />
                    <Button size="xs" variant="secondary" className="absolute right-2 top-2" onClick={() => { setFormData({ ...formData, image: '' }); setImageGuideMessage(''); }}>
                      빼기
                    </Button>
                  </div>
                )}
                <input type="file" accept="image/*" onChange={(e) => { handleImageFile(e.target.files?.[0]); e.target.value = ''; }} className="block w-full text-sm text-gray-600 file:mr-3 file:rounded-lg file:border-0 file:bg-gray-100 file:px-3 file:py-2 file:text-sm file:font-medium hover:file:bg-gray-200" aria-label="이미지 파일 올리기" />
                <input
                  id="location-image-url"
                  type="url"
                  value={formData.image.startsWith('data:') ? '' : formData.image}
                  onChange={(e) => {
                    setFormData({ ...formData, image: e.target.value });
                    setImageGuideMessage('주소로 넣은 이미지는 용량·해상도를 자동으로 확인하지 않아요.');
                  }}
                  className={inputClass()}
                  placeholder="또는 이미지 주소(https://…) 입력"
                />
                {imageGuideMessage && <p className="text-xs text-blue-600">{imageGuideMessage}</p>}
              </div>
            </Field>
          </div>
          <div className="mt-6 flex gap-2 border-t border-gray-100 pt-5">
            <Button type="submit" variant="primary" disabled={isRegion && countries.length === 0}>
              {isEdit ? '저장' : '등록'}
            </Button>
            <Button onClick={() => navigate('/locations')}>취소</Button>
          </div>
        </Card>
      </form>
    </div>
  );
}
